//! Set STOCK_ISO to the USA disc. Set MATRIX_INPUT to a directory with 01.json through 07.json.
//! Set MATRIX_OUTPUT to a new directory. The test writes local texture packs and HUD files.
use super::*;

#[test]
#[ignore]
fn matrix_exports() {
    use mssb_clone_core::{
        custom_textures::{file_name, rgba_png, Painted},
        texture::Gpc,
    };
    let iso = std::env::var_os("STOCK_ISO").unwrap();
    let base = Path::new(&iso);
    let inputs = PathBuf::from(std::env::var_os("MATRIX_INPUT").unwrap());
    let outputs = PathBuf::from(std::env::var_os("MATRIX_OUTPUT").unwrap());
    fs::create_dir(&outputs).unwrap();
    let disc = Disc::iso(base).unwrap();
    let dol = Dol::new(disc.system("main.dol").unwrap()).unwrap();
    let mut templates = BTreeMap::new();
    for c in 0..54 {
        let near = stock_pack::body(&disc, &dol, c).unwrap();
        let far = Gpc::new(disc.load_subfile(&dol, c * 19 + 1).unwrap()).unwrap();
        let plan = Painted::plan(&near, &far).unwrap();
        let mut options = near
            .textures
            .iter()
            .filter(|t| plan.iter().any(|e| e.1 == t.index))
            .collect::<Vec<_>>();
        options.sort_by_key(|t| std::cmp::Reverse(t.w * t.h));
        let t = options
            .first()
            .unwrap_or_else(|| panic!("No mapped texture for {c}"));
        println!(
            "TEMPLATE {c} {} far {:?}",
            file_name(t),
            plan.iter().filter(|e| e.1 == t.index).collect::<Vec<_>>()
        );
        templates.insert(c, (file_name(t), t.w, t.h));
    }
    let mut counts = [0; 54];
    let mut total = [0; 5];
    for g in 1..=7 {
        let mut input: Input =
            serde_json::from_slice(&fs::read(inputs.join(format!("{g:02}.json"))).unwrap())
                .unwrap();
        let mut changed = BTreeMap::new();
        let mut by_char = BTreeMap::<usize, BTreeSet<_>>::new();
        for side in [&input.lineup.away, &input.lineup.home] {
            for (i, p) in side.players.iter().enumerate() {
                let c = p.source_char_id;
                counts[c] += 1;
                let slot = i + 9 * usize::from(side.port != 0);
                let tag = 16 + slot as u8;
                let (key, w, h) = templates[&c].clone();
                let rgb = [
                    (slot % 3 * 110 + 15) as u8,
                    (slot / 3 % 3 * 110 + 15) as u8,
                    (slot / 9 * 210 + 22) as u8,
                ];
                let pixels = (0..w * h)
                    .flat_map(|n| {
                        [
                            rgb[0],
                            rgb[1],
                            rgb[2],
                            if (n % w + n / w) % 11 == 0 { 0 } else { 180 },
                        ]
                    })
                    .collect::<Vec<_>>();
                let png = rgba_png(w, h, &pixels).unwrap();
                let a = input.art.get_mut(&p.player_id).unwrap();
                assert!(
                    a.kit.is_empty()
                        && a.individual.is_empty()
                        && a.kit_overlay.is_empty()
                        && a.player_overlay.is_empty()
                );
                a.player_overlay.insert(key.clone(), STANDARD.encode(&png));
                let mut row = Appearance {
                    character: c,
                    tag,
                    ..Default::default()
                };
                let orig = stock_pack::build(&disc, &dol, std::slice::from_ref(&row)).unwrap();
                row.player_overlay.insert(key, png);
                let marked = stock_pack::build(&disc, &dol, &[row]).unwrap();
                let cov = &marked.coverage[0];
                assert!(cov.near == 1 && cov.far > 0);
                let mut delta = BTreeSet::new();
                for (k, v) in marked.files {
                    if orig.files[&k] != v {
                        delta.insert(format!("{:x}", Sha256::digest(&v)));
                        assert!(changed.insert(k, v).is_none());
                    }
                }
                assert!(!delta.is_empty());
                assert!(by_char.entry(c).or_default().insert(delta));
            }
        }
        let out = outputs.join(format!("{g:02}"));
        let s = write(input, base, &out).unwrap();
        assert!(!s.duplicate_looks);
        let pack = out.join("TexturePacks").join(&s.pack_name);
        let files = fs::read_dir(pack)
            .unwrap()
            .map(Result::unwrap)
            .filter(|e| e.path().extension().unwrap() == "png")
            .map(|e| {
                (
                    e.file_name().into_string().unwrap(),
                    fs::read(e.path()).unwrap(),
                )
            })
            .collect::<BTreeMap<_, _>>();
        assert_eq!(files.len(), s.files);
        for (k, v) in &changed {
            assert!(files[k] == *v);
        }
        let hud = fs::read_to_string(out.join("HudFiles/hud.json")).unwrap();
        let doc: Value =
            serde_json::from_slice(&fs::read(out.join("Matchup.json")).unwrap()).unwrap();
        assert_eq!(doc["hudSha256"], format!("{:x}", Sha256::digest(&hud)));
        assert_eq!(
            doc["packSha256"],
            fingerprint(&doc["lineup"], &hud, &files).unwrap()
        );
        let mut stats = [s.files, 0, 0, 0, 0];
        for c in &s.coverage {
            stats[1] += c.near;
            stats[2] += c.far;
            stats[3] += c.fallback_near;
            stats[4] += c.fallback_far;
        }
        for n in 0..5 {
            total[n] += stats[n];
        }
        println!(
            "GAME {g} {} {:?} changed {} pack {} HUD {}",
            doc["lineup"]["stadium"],
            stats,
            changed.len(),
            s.pack_sha256,
            s.hud_sha256
        );
    }
    println!("TOTAL {:?} counts {:?}", total, counts);
    assert!(counts.iter().all(|&n| n >= 2));
}

#[test]
#[ignore = "uses a private USA disc and writes a new local practice pack"]
fn duplicate_practice_export() {
    let iso = PathBuf::from(std::env::var_os("STOCK_ISO").unwrap());
    let path = PathBuf::from(std::env::var_os("PRACTICE_INPUT").unwrap());
    let folder = PathBuf::from(std::env::var_os("PRACTICE_OUTPUT").unwrap());
    let mut raw: Value = serde_json::from_slice(&fs::read(path).unwrap()).unwrap();
    let input: Input = serde_json::from_value(raw.clone()).unwrap();
    let l = &input.lineup;
    assert!(l.rehearsal && l.tag_set_id == -1 && !l.menu());
    let mut ids = BTreeSet::new();
    for side in [&l.home, &l.away] {
        let group: Vec<_> = side
            .players
            .iter()
            .filter(|p| p.source_char_id == 2)
            .collect();
        assert!(group.len() >= 2);
        let mut kit = None;
        for p in group {
            let layers = &input.art[&p.player_id];
            assert!(layers.kit.is_empty() && layers.individual.is_empty());
            assert!(!layers.kit_overlay.is_empty() && !layers.player_overlay.is_empty());
            assert_eq!(*kit.get_or_insert(&layers.kit_overlay), &layers.kit_overlay);
            assert!(ids.insert(layers.player_overlay.clone()));
        }
    }
    let players = ids.len();
    let summary = write(input, &iso, &folder).unwrap();
    assert_eq!(summary.coverage.len(), 18);
    assert_eq!(
        summary.coverage.iter().filter(|p| p.character == 2).count(),
        players
    );
    assert!(!summary.duplicate_looks);
    raw["expectedPackSha256"] = json!(summary.pack_sha256);
    raw["expectedHudSha256"] = json!(summary.hud_sha256);
    let tmp = tempfile::tempdir().unwrap();
    let profile = tmp.path().canonicalize().unwrap();
    for name in ["Config", "TexturePacks", "HudFiles"] {
        fs::create_dir(profile.join(name)).unwrap();
    }
    let installed = install(serde_json::from_value(raw).unwrap(), &iso, &profile).unwrap();
    assert_eq!(installed.pack_sha256, summary.pack_sha256);
    assert_eq!(installed.hud_sha256, summary.hud_sha256);
    assert_eq!(
        fs::read(folder.join("HudFiles/hud.json")).unwrap(),
        fs::read(profile.join("HudFiles/hud.json")).unwrap()
    );
    println!(
        "{players} picks, {} PNGs, pack {}, HUD {}",
        summary.files, summary.pack_sha256, summary.hud_sha256
    );
}
