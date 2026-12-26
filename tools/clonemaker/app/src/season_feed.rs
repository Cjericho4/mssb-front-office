//! One private, read-only OBS source bound to the IPv4 loopback interface.
use axum::{
    extract::{Request, State},
    http::{header, HeaderMap, Method, StatusCode},
    response::{Html, IntoResponse, Response},
    serve::Listener,
    Json, Router,
};
use serde_json::Value;
use std::{
    net::{Ipv4Addr, SocketAddr},
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;
use tokio::{
    io::{copy_bidirectional, duplex, DuplexStream},
    net::TcpListener,
    sync::{watch, Semaphore},
    task::JoinHandle,
    time::timeout,
};

const FAILED: &str = "Could not open the local label feed.";
type ReadFrame = Box<dyn Fn() -> Result<Value, String> + Send + Sync>;

#[derive(Default)]
pub(crate) struct LiveFeed(Mutex<Session>);

#[derive(Default)]
struct Session {
    revision: u64,
    active: Option<Running>,
}

struct Running {
    url: String,
    server: JoinHandle<()>,
    stop: watch::Sender<bool>,
}

impl Drop for Running {
    fn drop(&mut self) {
        self.stop.send_replace(true);
        self.server.abort();
    }
}

// Axum owns each accepted connection independently of its listening task.
// Bound both the lifetime and number of open sockets, including partial requests.
struct LocalListener {
    socket: TcpListener,
    stop: watch::Receiver<bool>,
    slots: Arc<Semaphore>,
}

impl Listener for LocalListener {
    type Io = DuplexStream;
    type Addr = SocketAddr;

    async fn accept(&mut self) -> (Self::Io, Self::Addr) {
        let slot = self
            .slots
            .clone()
            .acquire_owned()
            .await
            .expect("private semaphore");
        let (mut socket, addr) = Listener::accept(&mut self.socket).await;
        let (io, mut relay) = duplex(16384);
        let mut stop = self.stop.clone();
        tokio::spawn(async move {
            let _slot = slot;
            tokio::select! {
                biased;
                _ = stop.wait_for(|stopped| *stopped) => {}
                _ = timeout(Duration::from_secs(4),copy_bidirectional(&mut socket,&mut relay)) => {}
            }
        });
        (io, addr)
    }

    fn local_addr(&self) -> std::io::Result<Self::Addr> {
        self.socket.local_addr()
    }
}

const BOARD_URL: &str = "http://127.0.0.1:5260/api/v1/state?key=score.1";

fn board_fields(board: &Value) -> Option<Value> {
    // Scoreboard data can also contain broadcast configuration and player statistics.
    fn fields(source: &Value, keys: &[&str]) -> Option<Value> {
        let mut result = serde_json::json!({});
        for key in keys {
            if let Some(value) = source.get(*key) {
                if value.is_object() || value.is_array() {
                    return None;
                }
                result[*key] = value.clone();
            }
        }
        Some(result)
    }
    let mut view = fields(
        board,
        &[
            "game_id",
            "tag_set",
            "restored",
            "game_completed",
            "game_over",
            "live_following",
            "score_left",
            "score_right",
            "home_team",
            "stadium",
            "innings_selected",
            "inning",
            "half_inning",
            "balls",
            "strikes",
            "outs",
            "batter",
            "pitcher",
            "batter_roster_index",
            "pitcher_roster_index",
            "cbRioRunnerOn1",
            "cbRioRunnerOn2",
            "cbRioRunnerOn3",
            "runner1Name",
            "runner2Name",
            "runner3Name",
            "runner1_roster_index",
            "runner2_roster_index",
            "runner3_roster_index",
        ],
    )?;
    for side in ["1", "2"] {
        let team = &board["player"][side];
        let mut player = fields(
            team,
            &["rioName", "rioName_override", "port", "rio_captainIndex"],
        )?;
        for key in ["batting_hands", "fielding_hands"] {
            let hands = team[key].as_array()?;
            if hands.len() != 9
                || !hands
                    .iter()
                    .all(|hand| matches!(hand.as_u64(), Some(0 | 1)))
            {
                return None;
            }
            player[key] = team[key].clone();
        }
        let rows = team["character"].as_object()?;
        if rows.len() != 9 {
            return None;
        }
        for i in 0..9 {
            let key = i.to_string();
            let row = fields(rows.get(&key)?, &["name", "is_starred", "position"])?;
            player["character"][key] = row;
        }
        view["player"][side] = player;
    }
    Some(view)
}

struct Source {
    host: String,
    origin: String,
    page: String,
    frame: String,
    html: String,
    read: ReadFrame,
    client: reqwest::Client,
    endpoint: String,
    gate: Arc<Semaphore>,
    stop: watch::Receiver<bool>,
}

fn single(headers: &HeaderMap, name: &str, allowed: &[&str], optional: bool) -> bool {
    let all = headers.get_all(name);
    let mut values = all.iter();
    let Some(value) = values.next() else {
        return optional;
    };
    values.next().is_none() && allowed.iter().any(|v| value.as_bytes() == v.as_bytes())
}

impl Source {
    fn accepts(&self, request: &Request) -> bool {
        let h = request.headers();
        request.method() == Method::GET
            && request.uri().authority().is_none()
            && request.uri().query().is_none()
            && single(h, "host", &[&self.host], false)
            && single(h, "origin", &[&self.origin], true)
            && single(h, "sec-fetch-site", &["none", "same-origin"], true)
            && single(h, "content-length", &["0"], true)
            && !h.contains_key(header::TRANSFER_ENCODING)
            && !h.contains_key(header::UPGRADE)
            && !h.contains_key(header::EXPECT)
            && !*self.stop.borrow()
    }

    async fn scoreboard(&self) -> Option<Value> {
        let mut response = self.client.get(&self.endpoint).send().await.ok()?;
        if response.status() != StatusCode::OK {
            return None;
        }
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.ok()? {
            if bytes.len() + chunk.len() > 512 * 1024 {
                return None;
            }
            bytes.extend_from_slice(&chunk);
        }
        board_fields(&serde_json::from_slice(&bytes).ok()?)
    }

    async fn current(self: Arc<Self>) -> Option<Value> {
        let permit = self.gate.clone().try_acquire_owned().ok()?;
        let score = self.scoreboard().await?;
        let task = tokio::task::spawn_blocking(move || {
            let _permit = permit;
            if *self.stop.borrow() {
                return None;
            }
            let mut frame = (self.read)().ok()?;
            frame["score"] = score;
            Some(frame)
        });
        timeout(Duration::from_secs(1), task).await.ok()?.ok()?
    }
}

async fn serve(State(source): State<Arc<Source>>, request: Request) -> Response {
    let mut response = if !source.accepts(&request) {
        StatusCode::NOT_FOUND.into_response()
    } else if request.uri().path() == source.page {
        Html(source.html.clone()).into_response()
    } else if request.uri().path() == source.frame {
        match source.clone().current().await {
            Some(frame) if !*source.stop.borrow() => Json(frame).into_response(),
            _ => StatusCode::SERVICE_UNAVAILABLE.into_response(),
        }
    } else {
        StatusCode::NOT_FOUND.into_response()
    };
    for (key, value) in [
        ("cache-control", "no-store"),
        ("referrer-policy", "no-referrer"),
        ("x-content-type-options", "nosniff"),
        ("cross-origin-resource-policy", "same-origin"),
        ("x-frame-options", "DENY"),
        ("connection", "close"),
    ] {
        response
            .headers_mut()
            .insert(key, value.parse().expect("static header"));
    }
    response
}

async fn listen(html: String, read: ReadFrame) -> Result<Running, String> {
    listen_at(html, read, BOARD_URL.to_owned()).await
}

async fn listen_at(html: String, read: ReadFrame, endpoint: String) -> Result<Running, String> {
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_millis(650))
        .build()
        .map_err(|_| FAILED)?;
    let socket = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
        .await
        .map_err(|_| FAILED)?;
    let host = socket.local_addr().map_err(|_| FAILED)?.to_string();
    let origin = format!("http://{host}");
    let page = format!("/{}/", uuid::Uuid::new_v4());
    let url = format!("{origin}{page}");
    let (stop, rx) = watch::channel(false);
    let source = Source {
        client,
        endpoint,
        host,
        origin,
        frame: format!("{page}frame"),
        page,
        html,
        read,
        gate: Arc::new(Semaphore::new(1)),
        stop: rx.clone(),
    };
    let router = Router::new().fallback(serve).with_state(Arc::new(source));
    let listener = LocalListener {
        socket,
        stop: rx,
        slots: Arc::new(Semaphore::new(8)),
    };
    let server = tokio::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });
    Ok(Running { url, server, stop })
}

impl LiveFeed {
    fn begin(&self) -> u64 {
        let mut session = self.0.lock().unwrap_or_else(|p| p.into_inner());
        session.revision = session.revision.wrapping_add(1);
        session.revision
    }
    fn replace(&self, revision: u64, running: Running) -> Option<String> {
        let mut session = self.0.lock().unwrap_or_else(|p| p.into_inner());
        if session.revision != revision {
            return None;
        }
        let url = running.url.clone();
        session.active = Some(running);
        Some(url)
    }
    fn active(&self) -> Option<String> {
        let session = self.0.lock().unwrap_or_else(|p| p.into_inner());
        session
            .active
            .as_ref()
            .filter(|running| !running.server.is_finished())
            .map(|running| running.url.clone())
    }
    fn stop(&self) {
        let mut session = self.0.lock().unwrap_or_else(|p| p.into_inner());
        session.revision = session.revision.wrapping_add(1);
        session.active = None;
    }
}

#[tauri::command]
pub(crate) async fn start_league_feed(
    app: AppHandle,
    state: tauri::State<'_, LiveFeed>,
    lineup: Value,
    live_id: String,
) -> Result<Option<String>, String> {
    let revision = state.begin();
    let prepared = tauri::async_runtime::spawn_blocking(move || -> Result<_, String> {
        let Some(selected) = app
            .dialog()
            .file()
            .set_title("Select the Project Rio user folder for live labels")
            .blocking_pick_folder()
        else {
            return Ok(None);
        };
        let root = selected.into_path().map_err(|_| FAILED)?;
        let html = crate::season_overlay::render(lineup.clone(), &live_id)?;
        let read: ReadFrame =
            Box::new(move || crate::season_reports::label_frame(&root, &lineup, &live_id));
        read()
            .map_err(|_| "Check the selected Rio folder and live game before starting labels.")?;
        Ok(Some((html, read)))
    })
    .await
    .map_err(|_| FAILED)??;
    let Some((html, read)) = prepared else {
        return Ok(None);
    };
    let running = listen(html, read).await?;
    Ok(state.replace(revision, running))
}

#[tauri::command]
pub(crate) fn stop_league_feed(state: tauri::State<'_, LiveFeed>) {
    state.stop();
}

#[tauri::command]
pub(crate) fn active_league_feed(state: tauri::State<'_, LiveFeed>) -> Option<String> {
    state.active()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use tokio::{
        io::{AsyncReadExt, AsyncWriteExt},
        net::TcpStream,
    };

    async fn request(host: &str, path: &str, extra: &str) -> String {
        timeout(Duration::from_secs(2), async {
            let mut socket = TcpStream::connect(host).await.unwrap();
            socket
                .write_all(format!("GET {path} HTTP/1.1\r\nHost: {host}\r\n{extra}\r\n").as_bytes())
                .await
                .unwrap();
            let mut text = String::new();
            socket.read_to_string(&mut text).await.unwrap();
            text
        })
        .await
        .unwrap()
    }

    fn sample_board() -> Value {
        use serde_json::json;
        let mut team = json!({"rioName":"Example","stats":"sensitive","batting_hands":vec![0; 9],
            "fielding_hands":vec![1; 9]});
        for i in 0..9 {
            team["character"][i.to_string()] = json!({"name":"DK","position":"CF",
                "is_starred":false,"secret":"sensitive"});
        }
        json!({"game_id":"23","runner1_roster_index":0,"runner1Name":"DK",
            "cbRioRunnerOn1":true, "clone_session":"sensitive",
            "player":{"1":team,"2":team}})
    }

    #[test]
    fn private_board_exposes_only_label_fields() {
        let mut board = sample_board();
        let projected = board_fields(&board).unwrap();
        assert!(!projected.to_string().contains("sensitive"));
        assert_eq!(projected["runner1_roster_index"], 0);
        assert!(projected.get("runner2_roster_index").is_none());
        assert_eq!(projected["player"]["1"]["character"]["0"]["name"], "DK");
        board["player"]["1"]["rioName_override"] = serde_json::json!({"secret":"sensitive"});
        assert!(board_fields(&board).is_none());
        board = sample_board();
        board["player"]["2"]["batting_hands"][2] = serde_json::json!(-1);
        assert!(board_fields(&board).is_none());
    }

    async fn test_helper() -> (String, JoinHandle<()>) {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
        let url = format!(
            "http://{}/api/v1/state?key=score.1",
            listener.local_addr().unwrap()
        );
        let app = Router::new().fallback(|req: Request| async move {
            assert_eq!(req.method(), Method::GET);
            assert_eq!(req.uri().to_string(), "/api/v1/state?key=score.1");
            Json(sample_board())
        });
        let task = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        (url, task)
    }

    #[tokio::test]
    async fn serves_only_exact_private_routes_and_discards_failed_reads() {
        let calls = Arc::new(AtomicUsize::new(0));
        let reads = calls.clone();
        let (endpoint, helper) = test_helper().await;
        let running = listen_at(
            "<main>Labels</main>".into(),
            Box::new(move || {
                if reads.fetch_add(1, Ordering::SeqCst) == 0 {
                    Ok(serde_json::json!({"pitcher":3}))
                } else {
                    Err("private game folder".into())
                }
            }),
            endpoint,
        )
        .await
        .unwrap();
        let uri = running.url.parse::<axum::http::Uri>().unwrap();
        let host = uri.authority().unwrap().as_str();
        let page = uri.path();
        let frame = format!("{page}frame");
        let html = request(host, page, "").await;
        assert!(html.starts_with("HTTP/1.1 200"));
        assert!(html.contains("<main>Labels</main>"));
        for line in [
            "cache-control: no-store",
            "referrer-policy: no-referrer",
            "x-content-type-options: nosniff",
        ] {
            assert!(html.to_ascii_lowercase().contains(line));
        }
        assert!(!html
            .to_ascii_lowercase()
            .contains("access-control-allow-origin"));
        for path in [
            "/",
            "/frame",
            &format!("{page}../frame"),
            &format!("{page}%2e%2e/frame"),
            &format!("{frame}?file=x"),
            &format!("{frame}/"),
        ] {
            assert!(request(host, path, "").await.starts_with("HTTP/1.1 404"));
        }
        for header in [
            "Origin: null\r\n",
            "Origin: http://example.invalid\r\n",
            "Sec-Fetch-Site: cross-site\r\n",
            "Sec-Fetch-Site: same-site\r\n",
            "Content-Length: 1\r\n",
        ] {
            assert!(request(host, &frame, header)
                .await
                .starts_with("HTTP/1.1 404"));
        }
        let mut socket = TcpStream::connect(host).await.unwrap();
        socket
            .write_all(format!("GET {frame} HTTP/1.1\r\nHost: example.invalid\r\n\r\n").as_bytes())
            .await
            .unwrap();
        let mut text = String::new();
        timeout(Duration::from_secs(2), socket.read_to_string(&mut text))
            .await
            .unwrap()
            .unwrap();
        assert!(text.starts_with("HTTP/1.1 404"));
        assert_eq!(calls.load(Ordering::SeqCst), 0);
        let ok = request(
            host,
            &frame,
            &format!("Origin: http://{host}\r\nSec-Fetch-Site: same-origin\r\n"),
        )
        .await;
        assert!(ok.starts_with("HTTP/1.1 200"));
        let (_, body) = ok.split_once("\r\n\r\n").unwrap();
        let snapshot: Value = serde_json::from_str(body).unwrap();
        assert_eq!(snapshot["pitcher"], 3);
        assert_eq!(snapshot["score"]["runner1_roster_index"], 0);
        assert!(!body.contains("sensitive"));
        let failed = request(host, &frame, "").await;
        assert!(failed.starts_with("HTTP/1.1 503"));
        assert!(!failed.contains("pitcher") && !failed.contains("private"));
        helper.abort();
        let _ = helper.await;
        let offline = request(host, &frame, "").await;
        assert!(offline.starts_with("HTTP/1.1 503"));
    }

    #[tokio::test]
    async fn replacement_and_stop_close_pending_clients_and_invalidate_pending_starts() {
        let state = LiveFeed::default();
        let calls = Arc::new(AtomicUsize::new(0));
        let start = || {
            let calls = calls.clone();
            listen(
                "labels".into(),
                Box::new(move || {
                    calls.fetch_add(1, Ordering::SeqCst);
                    Ok(Value::Null)
                }),
            )
        };
        for replace in [true, false] {
            let url = state
                .replace(state.begin(), start().await.unwrap())
                .unwrap();
            assert_eq!(state.active(), Some(url.clone()));
            let uri = url.parse::<axum::http::Uri>().unwrap();
            let host = uri.authority().unwrap().as_str();
            let mut client = TcpStream::connect(host).await.unwrap();
            client
                .write_all(
                    format!("GET {}frame HTTP/1.1\r\nHost: {host}\r\n", uri.path()).as_bytes(),
                )
                .await
                .unwrap();
            tokio::task::yield_now().await;
            let pending = state.begin();
            if replace {
                let next = state
                    .replace(state.begin(), start().await.unwrap())
                    .unwrap();
                assert_ne!(next, url);
                assert_eq!(state.active(), Some(next));
            } else {
                state.stop();
                assert!(state.active().is_none());
            }
            let _ = client.write_all(b"\r\n").await;
            let mut reply = Vec::new();
            let _ = timeout(Duration::from_secs(2), client.read_to_end(&mut reply))
                .await
                .unwrap();
            assert!(reply.is_empty());
            assert!(state.replace(pending, start().await.unwrap()).is_none());
            assert_eq!(calls.load(Ordering::SeqCst), 0);
        }
    }
    #[tokio::test]
    #[ignore = "needs a private practice receipt and a local browser and mock scoreboard"]
    async fn browser_on_replayed_opening() {
        use std::{env, fs, path::Path, process::Command};
        let folder = env::var("MSSB_SAMPLE").unwrap();
        let open = |name| -> Value {
            serde_json::from_slice(&fs::read(Path::new(&folder).join(name)).unwrap()).unwrap()
        };
        let lineup = open("Matchup.json")["lineup"].take();
        let hud = open("away.json")["opening"].take();
        let live_id = hud["GameID"].as_str().unwrap().to_owned();
        assert_eq!(lineup["rehearsal"], true);
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().canonicalize().unwrap();
        fs::create_dir(root.join("HudFiles")).unwrap();
        fs::write(root.join("HudFiles/decoded.hud.json"), hud.to_string()).unwrap();
        let html = crate::season_overlay::render(lineup.clone(), &live_id).unwrap();
        let dir = root.clone();
        let read: ReadFrame =
            Box::new(move || crate::season_reports::label_frame(&dir, &lineup, &live_id));
        assert_eq!(read().unwrap()["event"], "0a");
        let server = listen(html, read).await.unwrap();
        let url = server.url.clone();
        let check = tokio::task::spawn_blocking(move || {
            Command::new("node")
                .arg("demo/feed.test.mjs")
                .env("LEAGUE_TEST_URL", url)
                .env("LEAGUE_TEST_ROOT", root)
                .status()
                .unwrap()
                .success()
        });
        assert!(timeout(Duration::from_secs(45), check)
            .await
            .unwrap()
            .unwrap());
    }
}
