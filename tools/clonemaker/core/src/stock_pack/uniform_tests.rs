use super::*;
use std::{fs, path::PathBuf};

#[test]
fn keys_distinguish_views_and_reject_aliases() {
    assert_eq!(template_key("t07_128x128.png"), Some((false, 7)));
    assert_eq!(template_key("far_t07_64x64.png"), Some((true, 7)));
    for name in [
        "far_t7_64x64.png",
        "far_t007_64x64.png",
        "FAR_t07_64x64.png",
        "../far_t07_64x64.png",
        "far_far_t07_64x64.png",
        "far_t256_1x1.png",
        "far_t00_1025x1.png",
        "far_t00_0x1.png",
    ] {
        assert_eq!(template_key(name), None, "{name}");
    }
}

#[test]
#[ignore = "needs a clean USA ISO and private Uniform Maker exports"]
fn uniform_maker_views() {
    let disc = Disc::iso(std::env::var_os("STOCK_ISO").unwrap()).unwrap();
    let dol = Dol::new(disc.system("main.dol").unwrap()).unwrap();
    let root = PathBuf::from(std::env::var_os("UNIFORM_FAR").unwrap());
    let spec: serde_json::Value =
        serde_json::from_slice(&fs::read(std::env::var_os("UNIFORM_SPEC").unwrap()).unwrap())
            .unwrap();
    let actors = spec.as_array().unwrap();
    assert_eq!(actors.len(), 54);
    for folder in [
        "overlay",
        "replacement",
        "overlay-all-parts",
        "replacement-all-parts",
    ] {
        let mut rows = Vec::new();
        let mut removed = 0;
        let mut inputs = 0;
        for group in 0..3 {
            for slot in 0..18 {
                let character = group * 18 + slot;
                let actor = actors[character]["name"].as_str().unwrap().replace('.', "");
                let files = tests::pngs(&root.join(folder).join(&actor));
                assert!(!files.is_empty(), "{actor}");
                inputs += files.len();
                let mut p = Appearance {
                    character,
                    tag: 0x10 + slot as u8,
                    ..Default::default()
                };
                let layer: fn(&mut Appearance) -> &mut BTreeMap<String, Vec<u8>> = match folder {
                    "overlay" => |a| &mut a.kit_overlay,
                    "replacement" => |a| &mut a.kit,
                    "overlay-all-parts" => |a| &mut a.player_overlay,
                    _ => |a| &mut a.individual,
                };
                let specific: Vec<_> = files
                    .keys()
                    .filter(|k| k.starts_with("far_"))
                    .cloned()
                    .collect();
                if !specific.is_empty() {
                    let templates = templates(&disc, &dol, character).unwrap();
                    for key in files.keys() {
                        assert!(templates.contains_key(key), "{actor}: {key}");
                    }
                    let near = body(&disc, &dol, character).unwrap();
                    let far =
                        Gpc::new(disc.load_subfile(&dol, character * 19 + 1).unwrap()).unwrap();
                    for key in specific {
                        *layer(&mut p) = files.clone();
                        layer(&mut p).remove(&key);
                        let error = views::select(&p, &near, &far)
                            .err()
                            .unwrap_or_else(|| panic!("accepted {actor} without {key}"));
                        assert!(
                            error.to_string().contains(&key),
                            "{actor} missing {key}: {error}"
                        );
                        removed += 1;
                    }
                }
                *layer(&mut p) = files;
                rows.push(p);
            }
            let players = &rows[group * 18..];
            let mut reference = None;
            for (scheme, builder) in [
                (
                    "low bits",
                    build_low_bits as fn(&Disc, &Dol, &[Appearance]) -> Result<Pack>,
                ),
                ("slot", build),
            ] {
                let pack = builder(&disc, &dol, players)
                    .unwrap_or_else(|e| panic!("{folder} {scheme} group {group}: {e}"));
                assert_eq!(pack.coverage.len(), 18);
                assert!(pack.coverage.iter().all(|c| c.near > 0 && c.far > 0));
                let coverage: Vec<_> = pack
                    .coverage
                    .into_iter()
                    .map(|c| (c.character, c.near, c.far, c.look_id))
                    .collect();
                if let Some(expected) = &reference {
                    assert_eq!(expected, &coverage);
                }
                reference = Some(coverage);
                eprintln!(
                    "{folder} {scheme} group {group}: 18 characters, {} PNGs",
                    pack.files.len()
                );
            }
        }
        // The occurrence hook leaves first instances of different characters unmarked.
        // Mirror both teams to exercise duplicate offsets without mixing shared originals.
        let mut roster: Vec<_> = (0..54).collect();
        roster.swap(42, 45);
        for group in 0..6 {
            let twins: Vec<_> = (0..18)
                .map(|slot| {
                    let row = &rows[roster[group + 6 * (slot % 9)]];
                    Appearance {
                        tag: 0x10 + slot as u8,
                        character: row.character,
                        kit: row.kit.clone(),
                        individual: row.individual.clone(),
                        kit_overlay: row.kit_overlay.clone(),
                        player_overlay: row.player_overlay.clone(),
                    }
                })
                .collect();
            let pack = build_duplicate_textures(&disc, &dol, &twins)
                .unwrap_or_else(|e| panic!("{folder} twins {group}: {e}"));
            assert_eq!(pack.coverage.len(), 18);
            assert!(pack.coverage.iter().all(|c| c.near > 0 && c.far > 0));
            for (a, b) in pack.coverage.iter().zip(&pack.coverage[9..]) {
                assert_eq!(a.look_id, b.look_id);
            }
            eprintln!(
                "{folder} occurrence group {group}: 9 mirrored characters, {} PNGs",
                pack.files.len()
            );
        }
        let collision = build_duplicate_textures(&disc, &dol, &rows[36..])
            .err()
            .expect("shared Goomba sheet");
        assert!(
            collision
                .to_string()
                .contains("Conflicting artwork for shared Rio texture")
        );
        assert_eq!(
            removed,
            if folder.ends_with("all-parts") {
                18
            } else {
                13
            }
        );
        eprintln!("{folder}: {inputs} files, {removed} missing-file checks");
    }
}
