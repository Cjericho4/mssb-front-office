//! Reads a league's website (tools/league-host) for a player who joined that league. Strangers run these
//! websites and anybody can send a player a link. So only fixed addresses are read, never written, and never
//! on a private network. The page checks the answers (ui/joined-league.mjs).
use reqwest::{
    dns::{Addrs, Name, Resolve, Resolving},
    header, redirect, tls, Client, Response, StatusCode, Url,
};
use serde::{Deserialize, Serialize};
use std::{
    error::Error,
    fmt,
    net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr},
    time::Duration,
};

/// A full season with 273 games has about 0.3 MB.
const MAX_BYTES: usize = 4 * 1024 * 1024;
const TIME_LIMIT: Duration = Duration::from_secs(20);

const BAD_LINK: &str = "This is not the address of a league website.";
const PRIVATE: &str = "This address is on a private network. Front Office only opens league websites on the internet. Ask your organizer for the right address.";
const NOT_A_LEAGUE: &str =
    "There is no league at this address. Ask your organizer for the address of your league's website.";
const MOVED: &str = "This address leads to another website. Open it in your browser. Then copy the address that you see there.";
const TOO_LARGE: &str =
    "The website sent far more than a league needs. Ask your organizer if the address is right.";
const SLOW: &str = "The website takes too long to answer. Try again later.";
const UNREACHABLE: &str =
    "The website cannot be reached. Check the address and your internet connection.";
const UNAVAILABLE: &str = "The website does not work right now. Try again later.";

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub(crate) enum Page {
    Seasons,
    Season { season: String },
    Manifest { season: String },
    Club { season: String, club: String },
    Roster { season: String, club: String },
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "status", rename_all = "lowercase")]
pub(crate) enum Answer {
    New {
        body: String,
        etag: Option<String>,
    },
    /// The saved copy is still right.
    Same,
    Missing,
}

/// Writes an ID again from its value, so that nothing else can get into an address.
fn id(text: &str) -> Result<String, String> {
    uuid::Uuid::parse_str(text)
        .map(|id| id.to_string())
        .map_err(|_| BAD_LINK.into())
}

impl Page {
    fn path(&self) -> Result<String, String> {
        let rest = match self {
            Page::Seasons => String::new(),
            Page::Season { season } => format!("/{}", id(season)?),
            Page::Manifest { season } => format!("/{}/manifest", id(season)?),
            Page::Club { season, club } => format!("/{}/clubs/{}", id(season)?, id(club)?),
            Page::Roster { season, club } => {
                format!("/{}/rosters/{}.json", id(season)?, id(club)?)
            }
        };
        Ok(format!("/api/v1/seasons{rest}"))
    }
}

fn public_v4(ip: Ipv4Addr) -> bool {
    let [a, b, c, _] = ip.octets();
    !(a == 0
        || ip.is_loopback()
        || ip.is_private()
        || ip.is_link_local()
        || ip.is_documentation()
        || a >= 224 // multicast, reserved, broadcast
        || a == 100 && b & 0xc0 == 64 // shared by the customers of a provider, and VPNs
        || a == 198 && b & 0xfe == 18 // network tests
        || a == 192 && b == 0 && c == 0)
}

fn public_v6(ip: Ipv6Addr) -> bool {
    let s = ip.segments();
    let v4 = |hi: u16, lo: u16| public_v4(Ipv4Addr::from((u32::from(hi) << 16) | u32::from(lo)));
    match s {
        [0, 0, 0, 0, 0, 0xffff, hi, lo] => v4(hi, lo),
        // How a network without IPv4 reaches an IPv4 address.
        [0x64, 0xff9b, 0, 0, 0, 0, hi, lo] => v4(hi, lo),
        [0x2002, hi, lo, ..] => v4(hi, lo),
        // Special uses: Teredo and others, documentation.
        [0x2001, b, ..] if b < 0x200 || b == 0xdb8 => false,
        [0x3fff, b, ..] if b < 0x1000 => false,
        _ => s[0] & 0xe000 == 0x2000,
    }
}

fn public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => public_v4(ip),
        IpAddr::V6(ip) => public_v6(ip),
    }
}

struct Site {
    url: Url,
    /// A test website on this computer. The only place where plain http is allowed.
    local: bool,
}

/// `site` is exactly "https://host" or "https://host:port".
fn site(site: &str) -> Result<Site, String> {
    let url = Url::parse(site).map_err(|_| BAD_LINK)?;
    let host = url.host_str().unwrap_or_default();
    let simple = |b: u8| b.is_ascii_alphanumeric() || b".-_:[]".contains(&b);
    if url.origin().ascii_serialization() != site || !host.bytes().all(simple) {
        return Err(BAD_LINK.into());
    }
    let local = url.scheme() == "http" && ["localhost", "127.0.0.1", "[::1]"].contains(&host);
    if !local && url.scheme() != "https" {
        return Err(BAD_LINK.into());
    }
    // Names are checked when they are looked up, see `Lookup`.
    let ip = host.trim_matches(['[', ']']).parse::<IpAddr>();
    if !local && ip.is_ok_and(|ip| !public(ip)) {
        return Err(PRIVATE.into());
    }
    Ok(Site { url, local })
}

#[derive(Debug)]
struct NotPublic;
impl fmt::Display for NotPublic {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str(PRIVATE)
    }
}
impl Error for NotPublic {}

fn checked(found: Vec<SocketAddr>, local: bool) -> Result<Vec<SocketAddr>, NotPublic> {
    let fits = |a: &SocketAddr| {
        if local {
            a.ip().is_loopback()
        } else {
            public(a.ip())
        }
    };
    if found.iter().all(fits) {
        Ok(found)
    } else {
        Err(NotPublic)
    }
}

/// Looks a name up and checks the result. The connection uses these same addresses, so the name cannot
/// lead somewhere else after the check.
struct Lookup {
    local: bool,
}
impl Resolve for Lookup {
    fn resolve(&self, name: Name) -> Resolving {
        let local = self.local;
        Box::pin(async move {
            let found = tokio::net::lookup_host((name.as_str(), 0)).await?.collect();
            Ok(Box::new(checked(found, local)?.into_iter()) as Addrs)
        })
    }
}

fn explain(error: &reqwest::Error) -> String {
    let mut cause: Option<&(dyn Error + 'static)> = Some(error);
    while let Some(e) = cause {
        if e.is::<NotPublic>() {
            return PRIVATE.into();
        }
        cause = e.source();
    }
    if error.is_timeout() {
        SLOW
    } else {
        UNREACHABLE
    }
    .into()
}

async fn body(mut response: Response) -> Result<String, String> {
    let mut bytes = Vec::new();
    while let Some(part) = response.chunk().await.map_err(|e| explain(&e))? {
        if bytes.len() + part.len() > MAX_BYTES {
            return Err(TOO_LARGE.into());
        }
        bytes.extend_from_slice(&part);
    }
    String::from_utf8(bytes).map_err(|_| NOT_A_LEAGUE.into())
}

async fn read(
    address: &str,
    page: &Page,
    etag: Option<String>,
    limit: Duration,
) -> Result<Answer, String> {
    let Site { mut url, local } = site(address)?;
    url.set_path(&page.path()?);
    let client = Client::builder()
        // A proxy would look the name up by itself, without the check above.
        .no_proxy()
        .redirect(redirect::Policy::none())
        .dns_resolver(Lookup { local })
        .min_tls_version(tls::Version::TLS_1_2)
        .user_agent("Front-Office")
        .timeout(limit)
        .build()
        .map_err(|_| UNREACHABLE)?;
    let mut request = client.get(url).header(header::ACCEPT, "application/json");
    if let Some(etag) = etag {
        request = request.header(header::IF_NONE_MATCH, etag);
    }
    let response = request.send().await.map_err(|e| explain(&e))?;
    let header = |name| {
        response
            .headers()
            .get(name)
            .and_then(|value| value.to_str().ok())
    };
    match response.status() {
        StatusCode::OK => {
            let json = header(header::CONTENT_TYPE)
                .is_some_and(|t| t.to_ascii_lowercase().starts_with("application/json"));
            if !json {
                return Err(NOT_A_LEAGUE.into());
            }
            let etag = header(header::ETAG)
                .filter(|tag| tag.len() <= 200)
                .map(Into::into);
            Ok(Answer::New {
                body: body(response).await?,
                etag,
            })
        }
        StatusCode::NOT_MODIFIED => Ok(Answer::Same),
        StatusCode::NOT_FOUND => Ok(Answer::Missing),
        status if status.is_redirection() => Err(MOVED.into()),
        status if status.is_server_error() || status == StatusCode::TOO_MANY_REQUESTS => {
            Err(UNAVAILABLE.into())
        }
        _ => Err(NOT_A_LEAGUE.into()),
    }
}

#[tauri::command]
pub(crate) async fn read_league_site(
    site: String,
    page: Page,
    etag: Option<String>,
) -> Result<Answer, String> {
    read(&site, &page, etag, TIME_LIMIT).await
}

fn club_address(address: &str, season: &str, club: &str) -> Result<Url, String> {
    let mut url = site(address)?.url;
    url.set_path(&format!("/s/{}/club/{}", id(season)?, id(club)?));
    Ok(url)
}

/// Opens the club's page in the browser.
#[tauri::command]
pub(crate) fn open_league_site(site: String, season: String, club: String) -> Result<(), String> {
    crate::open_url(club_address(&site, &season, &club)?.as_str());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;
    use tokio::{
        io::{AsyncReadExt, AsyncWriteExt},
        net::TcpListener,
    };

    const SEASON: &str = "11111111-2222-4333-8444-555555555555";
    const CLUB: &str = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

    #[test]
    fn only_fixed_addresses_can_be_read() {
        let path = |json: serde_json::Value| {
            serde_json::from_value::<Page>(json)
                .map_err(|e| e.to_string())
                .and_then(|page| page.path())
        };
        let base = "/api/v1/seasons";
        for (json, want) in [
            (serde_json::json!({"kind":"seasons"}), base.to_owned()),
            (
                serde_json::json!({"kind":"season","season":SEASON}),
                format!("{base}/{SEASON}"),
            ),
            (
                serde_json::json!({"kind":"manifest","season":SEASON}),
                format!("{base}/{SEASON}/manifest"),
            ),
            (
                serde_json::json!({"kind":"club","season":SEASON,"club":CLUB.to_uppercase()}),
                format!("{base}/{SEASON}/clubs/{CLUB}"),
            ),
            (
                serde_json::json!({"kind":"roster","season":SEASON,"club":CLUB}),
                format!("{base}/{SEASON}/rosters/{CLUB}.json"),
            ),
        ] {
            assert_eq!(path(json).unwrap(), want);
        }
        for bad in ["current", "", "..", "../../x", "11111111?x", "a/b"] {
            assert!(path(serde_json::json!({"kind":"season","season":bad})).is_err());
            assert!(path(serde_json::json!({"kind":"club","season":SEASON,"club":bad})).is_err());
        }
        assert!(path(serde_json::json!({"kind":"data","season":SEASON})).is_err());
    }

    #[test]
    fn a_site_is_https_and_nothing_but_a_host() {
        for good in [
            "https://league.example",
            "https://league.example:8443",
            "https://xn--bcher-kva.example",
            "https://8.8.8.8",
            "http://localhost:8787",
            "http://127.0.0.1:8787",
            "http://[::1]:8787",
        ] {
            assert!(site(good).is_ok(), "{good}");
        }
        for bad in [
            "",
            "league.example",
            "http://league.example",
            "http://localhost.example",
            "http://127.0.0.2:80",
            "https://league.example/",
            "https://league.example/x",
            "https://user@league.example",
            "https://user:pass@league.example",
            "https://league.example?x",
            "https://a&b.example",
            "https://a\"b.example",
            "https://b\u{fc}cher.example",
            "file:///etc/passwd",
            "ftp://league.example",
            "javascript:alert(1)",
            "data:text/html,x",
        ] {
            assert_eq!(site(bad).err().as_deref(), Some(BAD_LINK), "{bad}");
        }
        for private in [
            "https://127.0.0.1",
            "https://10.0.0.1",
            "https://192.168.1.1:8443",
            "https://169.254.169.254",
            "https://[::1]",
            "https://[fd00::1]",
            "https://[::ffff:c0a8:101]",
        ] {
            assert_eq!(site(private).err().as_deref(), Some(PRIVATE), "{private}");
        }
        // Other spellings of 127.0.0.1 do not get through either.
        for odd in ["https://2130706433", "https://0x7f.1", "https://127.1"] {
            assert!(site(odd).is_err(), "{odd}");
        }
    }

    #[test]
    fn private_and_special_addresses_are_not_public() {
        for ip in [
            "0.0.0.0",
            "10.1.2.3",
            "100.64.0.1",
            "100.127.255.255",
            "127.0.0.1",
            "169.254.1.1",
            "172.16.0.1",
            "172.31.255.255",
            "192.0.0.1",
            "192.0.2.1",
            "192.168.0.1",
            "198.18.0.1",
            "198.19.255.255",
            "198.51.100.1",
            "203.0.113.1",
            "224.0.0.1",
            "255.255.255.255",
            "::",
            "::1",
            "::7f00:1",
            "::ffff:127.0.0.1",
            "::ffff:192.168.0.1",
            "64:ff9b::a00:1",
            "64:ff9b:1::1",
            "2001::1",
            "2001:db8::1",
            "2002:c0a8:1::1",
            "3fff::1",
            "fc00::1",
            "fd12:3456::1",
            "fe80::1",
            "fec0::1",
            "ff02::1",
        ] {
            assert!(!public(ip.parse().unwrap()), "{ip}");
        }
        for ip in [
            "1.1.1.1",
            "100.63.0.1",
            "100.128.0.1",
            "172.32.0.1",
            "192.1.0.1",
            "198.20.0.1",
            "223.255.255.255",
            "::ffff:1.1.1.1",
            "64:ff9b::101:101",
            "2001:4860:4860::8888",
            "2002:101:101::1",
            "2606:4700::1111",
        ] {
            assert!(public(ip.parse().unwrap()), "{ip}");
        }
    }

    #[test]
    fn one_private_address_behind_a_name_is_enough_to_refuse_it() {
        let list = |ips: &[&str]| -> Vec<SocketAddr> {
            ips.iter()
                .map(|ip| SocketAddr::new(ip.parse().unwrap(), 0))
                .collect()
        };
        assert!(checked(list(&["1.1.1.1", "2606:4700::1111"]), false).is_ok());
        assert!(checked(list(&["1.1.1.1", "192.168.0.1"]), false).is_err());
        assert!(checked(list(&["127.0.0.1"]), false).is_err());
        assert!(checked(list(&["127.0.0.1", "::1"]), true).is_ok());
        assert!(checked(list(&["1.1.1.1"]), true).is_err());
    }

    /// A name that leads to this computer, as a hostile link could use.
    #[tokio::test]
    async fn a_name_for_a_private_address_is_refused_before_connecting() {
        let socket = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = socket.local_addr().unwrap().port();
        let error = read(
            &format!("https://localhost:{port}"),
            &Page::Seasons,
            None,
            Duration::from_secs(5),
        )
        .await
        .unwrap_err();
        assert_eq!(error, PRIVATE);
        let visit = tokio::time::timeout(Duration::from_millis(100), socket.accept()).await;
        assert!(visit.is_err(), "nothing may connect");
    }

    /// Answers one visitor with `reply`, then with `more` again and again. Returns what was asked.
    async fn answer(
        reply: String,
        more: &'static [u8],
        etag: Option<&str>,
        limit: Duration,
    ) -> (Result<Answer, String>, String) {
        let socket = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = format!("http://{}", socket.local_addr().unwrap());
        let server = tokio::spawn(async move {
            let (mut stream, _) = socket.accept().await.unwrap();
            let mut asked = Vec::new();
            while !asked.ends_with(b"\r\n\r\n") {
                asked.push(stream.read_u8().await.unwrap());
            }
            let _ = stream.write_all(reply.as_bytes()).await;
            while !more.is_empty() && stream.write_all(more).await.is_ok() {
                if more.len() < 100 {
                    tokio::time::sleep(Duration::from_millis(20)).await;
                }
            }
            String::from_utf8(asked).unwrap()
        });
        let page = Page::Season {
            season: SEASON.into(),
        };
        let result = read(&address, &page, etag.map(Into::into), limit).await;
        (result, server.await.unwrap())
    }

    fn reply(status: &str, headers: &str, body: &str) -> String {
        format!(
            "HTTP/1.1 {status}\r\nConnection: close\r\nContent-Length: {}\r\n{headers}\r\n{body}",
            body.len()
        )
    }

    const JSON: &str = "Content-Type: application/json; charset=utf-8\r\n";
    const SECONDS: Duration = Duration::from_secs(5);

    #[tokio::test]
    async fn reads_an_answer_and_says_nothing_about_the_player() {
        let good = reply("200 OK", &format!("{JSON}ETag: \"v4-x\"\r\n"), "{}");
        let (result, asked) = answer(good, b"", Some("\"v3-x\""), SECONDS).await;
        assert_eq!(
            result.unwrap(),
            Answer::New {
                body: "{}".into(),
                etag: Some("\"v4-x\"".into())
            }
        );
        let mut lines = asked.trim_end().split("\r\n");
        assert_eq!(
            lines.next().unwrap(),
            format!("GET /api/v1/seasons/{SEASON} HTTP/1.1")
        );
        let mut names: Vec<_> = lines
            .map(|l| l.split_once(':').unwrap().0.to_ascii_lowercase())
            .collect();
        names.sort();
        assert_eq!(names, ["accept", "host", "if-none-match", "user-agent"]);
        assert!(asked.contains("\"v3-x\"") && asked.contains("Front-Office\r\n"));

        let same = reply("304 Not Modified", "", "");
        assert_eq!(answer(same, b"", None, SECONDS).await.0, Ok(Answer::Same));
        let gone = reply("404 Not Found", JSON, "{}");
        assert_eq!(
            answer(gone, b"", None, SECONDS).await.0,
            Ok(Answer::Missing)
        );
    }

    #[tokio::test]
    async fn hostile_answers_are_refused() {
        let html = "Content-Type: text/html\r\n";
        for (given, want) in [
            (
                reply("302 Found", "Location: http://127.0.0.1:1/\r\n", ""),
                MOVED,
            ),
            (reply("301 Moved", "Location: /x\r\n", ""), MOVED),
            (reply("200 OK", html, "<script>"), NOT_A_LEAGUE),
            (reply("200 OK", "", "{}"), NOT_A_LEAGUE),
            (reply("403 Forbidden", JSON, "{}"), NOT_A_LEAGUE),
            (reply("503 Busy", JSON, "{}"), UNAVAILABLE),
            ("not http at all\r\n\r\n".into(), UNREACHABLE),
        ] {
            assert_eq!(answer(given, b"", None, SECONDS).await.0, Err(want.into()));
        }
    }

    #[tokio::test]
    async fn a_huge_answer_stops_early() {
        let endless = format!("HTTP/1.1 200 OK\r\nConnection: close\r\n{JSON}\r\n");
        let (result, _) = answer(endless, &[b' '; 65536], None, SECONDS * 4).await;
        assert_eq!(result, Err(TOO_LARGE.into()));
    }

    #[tokio::test]
    async fn a_slow_answer_ends_at_the_limit() {
        let start = Instant::now();
        let drip = format!("HTTP/1.1 200 OK\r\nConnection: close\r\n{JSON}\r\n");
        let (result, _) = answer(drip, b" ", None, Duration::from_millis(400)).await;
        assert_eq!(result, Err(SLOW.into()));
        assert!(start.elapsed() < Duration::from_secs(4));
    }

    #[tokio::test]
    async fn nobody_there() {
        let socket = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = format!("http://{}", socket.local_addr().unwrap());
        drop(socket);
        let result = read(&address, &Page::Seasons, None, SECONDS).await;
        assert_eq!(result, Err(UNREACHABLE.into()));
    }

    #[test]
    fn the_browser_gets_a_clean_address() {
        assert_eq!(
            club_address("https://league.example", SEASON, CLUB)
                .unwrap()
                .as_str(),
            format!("https://league.example/s/{SEASON}/club/{CLUB}")
        );
        for (site, club) in [
            ("https://league.example/?x", CLUB),
            ("http://league.example", CLUB),
            ("file:///x", CLUB),
            ("https://league.example", "../.."),
        ] {
            assert!(club_address(site, SEASON, club).is_err());
        }
    }

    /// Reads every page of a running league website: `LEAGUE_SITE=http://localhost:8787`.
    #[tokio::test]
    #[ignore = "needs a running league website"]
    async fn real_site() {
        let site = std::env::var("LEAGUE_SITE").unwrap();
        let get = |page| {
            let site = site.clone();
            async move {
                match read(&site, &page, None, TIME_LIMIT).await.unwrap() {
                    Answer::New { body, etag } => (
                        serde_json::from_str::<serde_json::Value>(&body).unwrap(),
                        etag.unwrap(),
                    ),
                    other => panic!("{other:?}"),
                }
            }
        };
        let text = |v: &serde_json::Value| v.as_str().unwrap().to_owned();
        let (list, _) = get(Page::Seasons).await;
        let season = text(&list["seasons"][0]["id"]);
        let (doc, etag) = get(Page::Season {
            season: season.clone(),
        })
        .await;
        let club = text(&doc["clubs"][0]["id"]);
        let (manifest, _) = get(Page::Manifest {
            season: season.clone(),
        })
        .await;
        assert_eq!(manifest["format"], "mssb-league-manifest-v1");
        let (page, _) = get(Page::Club {
            season: season.clone(),
            club: club.clone(),
        })
        .await;
        assert_eq!(page["club"]["id"], club);
        let (roster, _) = get(Page::Roster {
            season: season.clone(),
            club,
        })
        .await;
        assert_eq!(roster["Roster Format"], 1);
        let again = read(&site, &Page::Season { season }, Some(etag), TIME_LIMIT).await;
        assert_eq!(again, Ok(Answer::Same));
        let missing = Page::Season {
            season: SEASON.into(),
        };
        let gone = read(&site, &missing, None, TIME_LIMIT).await;
        assert_eq!(gone, Ok(Answer::Missing));
    }
}
