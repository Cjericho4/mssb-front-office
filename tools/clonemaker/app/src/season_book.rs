use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Deserialize;
use serde_json::json;
use std::collections::HashSet;
use std::io::{Cursor, Write};
use tauri::AppHandle;
use zip::{write::SimpleFileOptions, CompressionMethod, ZipWriter};

const SIZE: u32 = 256;
const BYTES: usize = (SIZE * SIZE * 4) as usize;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Book {
    name: String,
    mode: String,
    owners: Vec<Owner>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Owner {
    rio: String,
    code: String,
    pixels: String,
}

fn badge(pixels: &str) -> Result<Vec<u8>, String> {
    if pixels.len() != BYTES.div_ceil(3) * 4 {
        return Err("Check the club badge size.".into());
    }
    let bytes = STANDARD
        .decode(pixels)
        .map_err(|_| "Check the club badge.")?;
    if bytes.len() != BYTES || !bytes.as_chunks::<4>().0.iter().any(|p| p[3] != 0) {
        return Err("Use a visible 256 × 256 club badge.".into());
    }
    let mut result = Vec::new();
    let mut encoder = png::Encoder::new(&mut result, SIZE, SIZE);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    let mut writer = encoder.write_header().map_err(|e| e.to_string())?;
    writer.write_image_data(&bytes).map_err(|e| e.to_string())?;
    writer.finish().map_err(|e| e.to_string())?;
    Ok(result)
}

fn archive(input: Book) -> Result<Vec<u8>, String> {
    let label = |s: &str| {
        !s.is_empty()
            && s.trim() == s
            && s.chars().count() <= 128
            && !s.chars().any(char::is_control)
    };
    if !(2..=14).contains(&input.owners.len()) || !label(&input.name) || !label(&input.mode) {
        return Err("Check the book name, exact mode name and season clubs.".into());
    }
    let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    let mut rows = Vec::new();
    let mut names = HashSet::new();
    let mut codes = HashSet::new();
    for owner in input.owners {
        let rio = caseless::default_case_fold_str(&owner.rio);
        if !label(&owner.rio)
            || owner.rio.len() > 30
            || rio == "cpu"
            || owner.rio.starts_with('+')
            || owner
                .rio
                .chars()
                .any(|c| c.is_whitespace() || "_\"\\-".contains(c))
            || !names.insert(rio)
        {
            return Err(
                "Set one distinct Rio username per human club owner in Club details.".into(),
            );
        }
        if !(2..=5).contains(&owner.code.len())
            || !owner
                .code
                .bytes()
                .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
            || !codes.insert(owner.code.clone())
        {
            return Err("Give each club a unique short code.".into());
        }
        let path = format!("logos/{}.png", owner.code.to_ascii_lowercase());
        let png = badge(&owner.pixels)?;
        writer
            .start_file(&path, options)
            .map_err(|e| e.to_string())?;
        writer.write_all(&png).map_err(|e| e.to_string())?;
        rows.push(json!({"identities":{"rioName":owner.rio},"display":{"tag":owner.rio,"prefix":owner.code},"logo":path}));
    }
    let doc = json!({"version":2,"kind":"prsh-address-book",
        "exportedAt":chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs,true),
        "book":{"name":input.name,"modes":[input.mode],"community":""},
        "participants":rows});
    writer
        .start_file("book.json", options)
        .map_err(|e| e.to_string())?;
    serde_json::to_writer(&mut writer, &doc).map_err(|e| e.to_string())?;
    Ok(writer.finish().map_err(|e| e.to_string())?.into_inner())
}

#[tauri::command]
pub(crate) async fn save_stream_book(
    app: AppHandle,
    input: Book,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = archive(input)?;
        crate::rio_teams::save_document(
            &app,
            &bytes,
            "Front-Office.prsh-book.zip",
            "Stream Helper address book",
            "zip",
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    fn sample() -> Book {
        let owners = [("Summit", "PIN"), ("Harbor", "HBR")].map(|(rio, code)| Owner {
            rio: rio.into(),
            code: code.into(),
            pixels: STANDARD.encode(vec![255; BYTES]),
        });
        Book {
            name: "Test league".into(),
            mode: "Front Office Practice".into(),
            owners: owners.into(),
        }
    }
    #[test]
    fn prsh_native_book_has_only_humans_and_badges() {
        let data = archive(sample()).unwrap();
        let mut zip = zip::ZipArchive::new(Cursor::new(data)).unwrap();
        assert_eq!(zip.len(), 3);
        let doc: serde_json::Value =
            serde_json::from_reader(zip.by_name("book.json").unwrap()).unwrap();
        assert_eq!(doc["kind"], "prsh-address-book");
        assert_eq!(doc["version"], 2);
        assert_eq!(doc["book"]["modes"], json!(["Front Office Practice"]));
        assert_eq!(
            doc["participants"][0],
            json!({"identities":{"rioName":"Summit"},"display":{"tag":"Summit","prefix":"PIN"},"logo":"logos/pin.png"})
        );
        for file in ["logos/pin.png", "logos/hbr.png"] {
            let mut header = [0; 24];
            zip.by_name(file).unwrap().read_exact(&mut header).unwrap();
            assert_eq!(&header[0..8], b"\x89PNG\r\n\x1a\n");
            assert_eq!(header[16..20], SIZE.to_be_bytes());
            assert_eq!(header[20..24], SIZE.to_be_bytes());
        }
    }
    #[test]
    fn rejects_ambiguous_or_private_owner_exports() {
        for (a, b) in [
            ("Summit", "summit"),
            (" Straße ", "Strasse"),
            ("Straße", "STRASSE"),
            ("CPU", "Real"),
            ("", "Real"),
        ] {
            let mut book = sample();
            book.owners[0].rio = a.into();
            book.owners[1].rio = b.into();
            assert!(archive(book).is_err());
        }
        for bad in ["../a", "PIN", "A/B", "TOOLONG"] {
            let mut book = sample();
            book.owners[1].code = bad.into();
            assert!(archive(book).is_err());
        }
        let mut book = sample();
        book.owners[0].pixels = STANDARD.encode(vec![0; BYTES]);
        assert!(archive(book).is_err());
        let extra = json!({"name":"Test","owners":[],"mode":"Practice","trades":[]});
        assert!(serde_json::from_value::<Book>(extra).is_err());
    }
    #[test]
    #[ignore = "requires a generated local badge input and a new ZIP path"]
    fn export_stream_book_fixture() {
        let path = std::env::var("PRSH_BOOK_INPUT").unwrap();
        let input = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
        let bytes = archive(input).unwrap();
        let mut out =
            std::fs::File::create_new(std::env::var("PRSH_BOOK_OUTPUT").unwrap()).unwrap();
        out.write_all(&bytes).unwrap();
    }
}
