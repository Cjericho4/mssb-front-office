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
        let mut originals = Vec::new();
        let mut marked = Vec::new();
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
                originals.push(Appearance {
                    character: c,
                    tag,
                    ..Default::default()
                });
                row.player_overlay.insert(key, png);
                marked.push(row);
            }
        }
        let original = stock_pack::build_low_bits(&disc, &dol, &originals).unwrap();
        let expected = stock_pack::build_low_bits(&disc, &dol, &marked).unwrap();
        for c in &expected.coverage {
            assert!(c.near == 1 && c.far > 0);
            assert!(by_char
                .entry(c.character)
                .or_default()
                .insert(c.look_id.clone()));
        }
        let changed = expected
            .files
            .into_iter()
            .filter(|(k, v)| original.files[k] != *v)
            .collect::<BTreeMap<_, _>>();
        assert!(changed.len() >= 18);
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

#[test]
#[ignore = "needs a private USA disc and three different confirmed practice inputs"]
fn consecutive_private_installs() {
    let iso = PathBuf::from(std::env::var_os("STOCK_ISO").unwrap());
    let cases = PathBuf::from(std::env::var_os("PRACTICE_SERIES").unwrap());
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().canonicalize().unwrap();
    for dir in ["Config", "GameSettings", "HudFiles", "TexturePacks"] {
        fs::create_dir(root.join(dir)).unwrap();
    }
    let code_path = root.join("GameSettings/GYQE01.ini");
    let gfx_path = root.join("Config/GFX.ini");
    let hud_path = root.join("HudFiles/hud.json");
    let code = format!("[Gecko]\n$Desk\n{}[Gecko_Enabled]\n$Desk\n", hook::CODE);
    fs::write(&code_path, &code).unwrap();
    let mut names = BTreeSet::new();
    for game in 1..=3 {
        let bytes = fs::read(cases.join(format!("{game}.json"))).unwrap();
        let mut input: Input = serde_json::from_slice(&bytes).unwrap();
        assert!(input.lineup.rehearsal && !input.lineup.menu());
        let out = root.join(format!("export-{game}"));
        let built = write(serde_json::from_slice(&bytes).unwrap(), &iso, &out).unwrap();
        let name = format!("League {}", &built.pack_sha256[..16]);
        assert!(names.insert(name.clone()));
        assert_eq!(
            fs::read(out.join(hook::FILE)).unwrap(),
            hook::CODE.as_bytes()
        );
        input.expected_hud_sha256 = Some(built.hud_sha256.clone());
        input.expected_pack_sha256 = Some(built.pack_sha256.clone());
        let installed = install(input, &iso, &root).unwrap();
        assert_eq!(installed.pack_sha256, built.pack_sha256);
        assert_eq!(
            fs::read(&hud_path).unwrap(),
            fs::read(out.join("HudFiles/hud.json")).unwrap()
        );
        assert!(hook::preflight(&root, &name, true).is_err());
        let gfx =
            format!("[Settings]\nHiresTextures = True\nTexturePacksActiveBaseball = {name}\n");
        fs::write(&gfx_path, &gfx).unwrap();
        hook::preflight(&root, &name, true).unwrap();
        for other in &names {
            assert_eq!(hook::preflight(&root, other, true).is_ok(), other == &name);
        }
        assert_eq!(fs::read_to_string(&code_path).unwrap(), code);
        assert_eq!(fs::read_to_string(&gfx_path).unwrap(), gfx);
    }
    let old = format!("[Gecko]\n$Older\nC20C0770 0000002F\n[Gecko_Enabled]\n$Older\n{code}");
    fs::write(&code_path, old).unwrap();
    let prior = fs::read(&hud_path).unwrap();
    let mut raw: Value = serde_json::from_slice(&fs::read(cases.join("1.json")).unwrap()).unwrap();
    let doc: Value =
        serde_json::from_slice(&fs::read(root.join("export-1/Matchup.json")).unwrap()).unwrap();
    raw["expectedHudSha256"] = doc["hudSha256"].clone();
    raw["expectedPackSha256"] = doc["packSha256"].clone();
    let error = install(serde_json::from_value(raw).unwrap(), &iso, &root)
        .err()
        .unwrap();
    assert!(error.contains("Conflicting"), "{error}");
    assert_eq!(fs::read(hud_path).unwrap(), prior);
}
