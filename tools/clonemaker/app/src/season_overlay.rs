use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use tauri::AppHandle;

pub(crate) fn render(mut lineup: Value, live_id: &str) -> Result<String, String> {
    if live_id.is_empty()
        || live_id.len() > 13
        || live_id.starts_with('0')
        || !live_id
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
        || lineup["format"] != "mssb-stock-lineup-v1"
        || lineup["confirmed"] != true
        || lineup["startGameId"] == live_id
        || ["away", "home"]
            .iter()
            .any(|s| lineup[s]["players"].as_array().is_none_or(|r| r.len() != 9))
    {
        return Err("Use the confirmed matchup and the live Rio game ID.".into());
    }
    for key in ["bookId", "gameId", "agreed"] {
        if let Some(doc) = lineup.as_object_mut() {
            doc.remove(key);
        }
    }
    for side in ["away", "home"] {
        lineup[side]["teamId"] = json!(side);
        for i in 0..9 {
            if !lineup[side]["players"][i].is_object() {
                return Err("Invalid roster.".into());
            }
            lineup[side]["players"][i]["playerId"] = json!(format!("{side}-{i}"));
        }
    }
    let bytes = serde_json::to_vec(&json!({"lineup":lineup,"liveId":live_id}))
        .map_err(|e| e.to_string())?;
    if bytes.len() > 96 * 1024 {
        return Err("The confirmed lineup is too large.".into());
    }
    let socket = include_str!("../overlay/socket.io-4.7.5.min.js")
        .split("//# sourceMappingURL=")
        .next()
        .unwrap();
    Ok(include_str!("../overlay/cards.html")
        .replace(
            "__SOCKET_LICENSE__",
            include_str!("../overlay/LICENSE.socket.io-client.txt"),
        )
        .replace("__SOCKET_CLIENT__", socket)
        .replace("__STATE_MODULE__", include_str!("../ui/season-overlay.mjs"))
        .replace("__CONFIG__", &STANDARD.encode(bytes)))
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct TeamScore {
    name: String,
    code: String,
    runs: u16,
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct FinalCard {
    away: TeamScore,
    home: TeamScore,
    practice: bool,
}

impl TeamScore {
    fn section(&self, side: &str) -> Result<String, String> {
        if !(2..=5).contains(&self.code.len())
            || !self
                .code
                .bytes()
                .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
            || self.name.trim().is_empty()
            || self.name.chars().count() > 64
            || self.name.chars().any(char::is_control)
        {
            return Err("Check the club name and code.".into());
        }
        let name = self
            .name
            .replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;");
        let class = if self.runs >= 1000 { "long" } else { "" };
        Ok(format!(
            r#"<section><div><small>{side} · {}</small><span>{name}</span></div><strong class="{class}">{}</strong></section>"#,
            self.code, self.runs
        ))
    }
}

fn final_page(card: FinalCard) -> Result<String, String> {
    let away = card.away.section("Away")?;
    let home = card.home.section("Home")?;
    let label = if card.practice {
        "Practice"
    } else {
        "Rio report"
    };
    let result = format!("{away}<header>Final<small>{label}</small></header>{home}");
    Ok(include_str!("../overlay/final.html").replace("__RESULT__", &result))
}

#[tauri::command]
pub(crate) async fn save_league_final(
    app: AppHandle,
    card: FinalCard,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let page = final_page(card)?;
        crate::rio_teams::save_document(
            &app,
            page.as_bytes(),
            "League-Desk-Final.html",
            "Final score",
            "html",
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires the final score data and a new HTML path"]
    fn export_final_score_fixture() {
        use std::io::Write;
        let path = std::env::var("FINAL_SCORE_INPUT").unwrap();
        let data = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
        let html = final_page(data).unwrap();
        let mut out =
            std::fs::File::create_new(std::env::var("FINAL_SCORE_OUTPUT").unwrap()).unwrap();
        out.write_all(html.as_bytes()).unwrap();
    }

    #[test]
    fn final_card_contains_only_team_scores_and_escaped_labels() {
        let mut input = json!({"away":{"code":"AA","name":"<script>A & B</script>","runs":14},
            "home":{"code":"HH","name":"Home","runs":15},"practice":true});
        let page = final_page(serde_json::from_value(input.clone()).unwrap()).unwrap();
        assert!(page.contains("&lt;script&gt;A &amp; B&lt;/script&gt;"));
        assert!(
            !page.contains("<script")
                && !page.contains("127.0.0.1")
                && !page.contains("__RESULT__")
        );
        assert!(
            page.contains(">14</strong>")
                && page.contains(">15</strong>")
                && page.contains("Practice")
        );
        input["practice"] = json!(false);
        assert!(final_page(serde_json::from_value(input.clone()).unwrap())
            .unwrap()
            .contains("Rio report"));
        input["away"]["code"] = json!("<a>");
        assert!(final_page(serde_json::from_value(input.clone()).unwrap()).is_err());
        input["home"]["account"] = json!("private");
        assert!(serde_json::from_value::<FinalCard>(input).is_err());
    }

    #[test]
    fn only_static_source_and_encoded_roster_enter_html() {
        let bad = "</script><img src=bad>";
        let p = json!({"displayName":bad});
        let mut l = json!({"format":"mssb-stock-lineup-v1","confirmed":true,"startGameId":"f",
            "away":{"players":vec![p.clone();9]},"home":{"players":vec![p;9]}});
        for id in ["", "0", "0ab", "ABC", "f", "invalid", "12345678901234"] {
            assert!(render(l.clone(), id).is_err());
        }
        let page = render(l.clone(), "b2").unwrap();
        assert!(!page.contains(bad));
        assert_eq!(page.matches("</script>").count(), 2);
        assert!(page.contains("connect-src 'self' ws://127.0.0.1:5260"));
        assert!(page.contains("v1.state.get") && page.contains("The MIT License"));
        assert!(!page.contains("sourceMappingURL="));
        l["home"]["players"] = json!([]);
        assert!(render(l, "2").is_err());
    }
}
