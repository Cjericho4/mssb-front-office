//! The Project Rio versions that Front Office supports. ui/rio-versions.mjs has the same list and
//! says what changed in Rio's files between them.
use serde_json::Value;

/// The second value: Superstars keep their bonus after a Fast Reset.
const VERSIONS: &[(&str, bool)] = &[("2.3.2", true), ("2.3.1", false), ("2.3.0", false)];

pub(crate) fn supported(version: &str) -> bool {
    VERSIONS.iter().any(|(v, _)| *v == version)
}

pub(crate) fn fast_reset_stars(version: &str) -> bool {
    VERSIONS.contains(&(version, true))
}

fn name(version: &Value) -> String {
    match version.as_str() {
        Some(v)
            if (1..=24).contains(&v.len())
                && v.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"_.+-".contains(&b)) =>
        {
            format!("Rio {v}")
        }
        _ => "an unknown Rio version".into(),
    }
}

/// `what` starts the sentence, for example "This lineup is for".
pub(crate) fn check(what: &str, version: &Value) -> Result<(), String> {
    if version.as_str().is_some_and(supported) {
        return Ok(());
    }
    Err(format!(
        "{what} {}. This Front Office supports Rio {}.",
        name(version),
        VERSIONS
            .iter()
            .map(|(v, _)| *v)
            .collect::<Vec<_>>()
            .join(", ")
    ))
}

/// The lineup decides the version. Every file of its game must have the same one.
pub(crate) fn check_same(lineup: &Value, hud: &Value) -> Result<(), String> {
    let wanted = &lineup["version"];
    check("This lineup is for", wanted)?;
    if hud["Version"] == *wanted {
        return Ok(());
    }
    Err(format!(
        "This matchup is for {}, but the active game is from {}. Both players need the same version.",
        name(wanted),
        name(&hud["Version"])
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn unknown_and_mixed_versions_are_named() {
        for &(version, stars) in VERSIONS {
            assert!(check("This lineup is for", &json!(version)).is_ok());
            assert_eq!(fast_reset_stars(version), stars);
        }
        assert!(!fast_reset_stars("2.3.3"));
        for (version, text) in [
            (json!("2.3.3"), "for Rio 2.3.3."),
            (json!("<b>"), "for an unknown Rio version."),
            (Value::Null, "for an unknown Rio version."),
        ] {
            let error = check("This lineup is for", &version).unwrap_err();
            assert!(error.contains(text) && error.contains("supports Rio 2.3.2, 2.3.1, 2.3.0."));
        }
        let lineup = json!({"version":"2.3.2"});
        assert!(check_same(&lineup, &json!({"Version":"2.3.2"})).is_ok());
        let error = check_same(&lineup, &json!({"Version":"2.3.0"})).unwrap_err();
        assert!(error.contains("for Rio 2.3.2") && error.contains("from Rio 2.3.0"));
        assert!(check_same(&json!({}), &json!({})).is_err());
    }
}
