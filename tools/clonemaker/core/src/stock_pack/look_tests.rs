//! The matching that a Rio client would do for roster files with looks, checked on the real disc.
use super::*;
use std::collections::HashMap;

fn disc() -> (Disc, Dol) {
    let disc = Disc::iso(std::env::var_os("STOCK_ISO").unwrap()).unwrap();
    let dol = Dol::new(disc.system("main.dol").unwrap()).unwrap();
    (disc, dol)
}

fn models(disc: &Disc, dol: &Dol, character: usize) -> [Gpc; 2] {
    let far = disc.load_subfile(dol, character * 19 + 1).unwrap();
    [body(disc, dol, character).unwrap(), Gpc::new(far).unwrap()]
}

/// Byte 7 of the picture plus the marker, once for each picture.
fn added(g: &Gpc, t: &Texture, marker: u8) -> String {
    let byte = g.data[t.data + 7].wrapping_add(marker);
    name(g, t, byte).unwrap()
}

/// What gecko pull request 26 does today: a model that lists a picture twice adds the marker twice.
fn added_per_record(g: &Gpc, t: &Texture, marker: u8) -> String {
    name(g, t, occurrence_byte(g, t, marker).unwrap()).unwrap()
}

/// Every texture of both models in one flat color, so that no other look can be mistaken for it.
fn solid(disc: &Disc, dol: &Dol, character: usize, color: u8) -> Appearance {
    let mut art = Appearance {
        character,
        tag: 0x10,
        ..Default::default()
    };
    let [near, far] = models(disc, dol, character);
    for (g, prefix) in [(&far, "far_"), (&near, "")] {
        for t in &g.textures {
            let ink = [color, 255 - color, 90, 255].repeat(t.w * t.h);
            let key = format!("{prefix}{}", custom_textures::file_name(t));
            art.individual.insert(
                key.clone(),
                custom_textures::rgba_png(t.w, t.h, &ink).unwrap(),
            );
            // Front Office refuses a few close-up parts that have no known distant part.
            if views::select(&art, &near, &far).is_err() {
                art.individual.remove(&key);
            }
        }
    }
    art
}

#[test]
#[ignore = "requires the private US ISO"]
fn spot_markers_give_every_texture_its_own_name() {
    let (disc, dol) = disc();
    let mut stock = BTreeMap::new();
    let mut marked = HashMap::new();
    let mut today = HashMap::new();
    let mut clashes = BTreeSet::new();
    let mut shared: BTreeMap<String, BTreeSet<usize>> = BTreeMap::new();
    for character in 0..54 {
        for g in models(&disc, &dol, character) {
            for t in &g.textures {
                let original = marked_name(&g, t, Mark::None).unwrap();
                shared
                    .entry(original.clone())
                    .or_default()
                    .insert(character);
                for marker in 1..=18 {
                    let key = added(&g, t, marker);
                    let owner = (original.clone(), marker);
                    let first = marked.entry(key).or_insert_with(|| owner.clone());
                    assert_eq!(*first, owner);
                    let key = added_per_record(&g, t, marker);
                    if *today.entry(key).or_insert_with(|| owner.clone()) != owner {
                        clashes.insert(original.clone());
                    }
                }
                stock.insert(original, ());
            }
        }
    }
    assert!(stock.keys().all(|key| !marked.contains_key(key)));
    let several = shared.values().filter(|c| c.len() > 1).count();
    eprintln!(
        "{} pictures, {several} shared by characters, {} marked names, {} pictures clash if marked per record",
        stock.len(),
        marked.len(),
        clashes.len()
    );
}

#[test]
#[ignore = "requires the private US ISO"]
fn looks_follow_the_player_to_any_roster_spot() {
    let (disc, dol) = disc();
    // Two DKs and two Toads on one team, one DK on the other. Everybody else has no look.
    let worn = [2, 13, 2, 13, 0, 1, 4, 5, 6, 2, 0, 1, 4, 5, 6, 7, 8, 9];
    let with_look = |i: usize| i < 4 || i == 9;
    let looks: Vec<_> = (0..18)
        .map(|i| {
            with_look(i).then(|| {
                build_look(&disc, &dol, &solid(&disc, &dol, worn[i], 10 * i as u8)).unwrap()
            })
        })
        .collect();
    // Three lineups: as written, batting order reversed, and the two players on the other ports.
    let orders: [Vec<usize>; 3] = [
        (0..18).collect(),
        (0..9).rev().chain((9..18).rev()).collect(),
        (9..18).chain(0..9).collect(),
    ];
    for order in orders {
        // Rio's part: from the marker table and the looks to the names that the game will ask for.
        let mut table = HashMap::new();
        for (spot, &player) in order.iter().enumerate() {
            let Some(look) = &looks[player] else { continue };
            for g in models(&disc, &dol, worn[player]) {
                for t in &g.textures {
                    if let Some(png) = look.get(&marked_name(&g, t, Mark::None).unwrap()) {
                        let old = table.insert(added(&g, t, spot as u8 + 1), png);
                        assert!(old.is_none_or(|old| old == png));
                    }
                }
            }
        }
        // Front Office's own pack for the same lineup must show the same pictures.
        let players: Vec<_> = order
            .iter()
            .enumerate()
            .map(|(spot, &player)| Appearance {
                tag: 0x10 + spot as u8,
                ..if with_look(player) {
                    solid(&disc, &dol, worn[player], 10 * player as u8)
                } else {
                    Appearance {
                        character: worn[player],
                        ..Default::default()
                    }
                }
            })
            .collect();
        let pack = build_low_bits(&disc, &dol, &players).unwrap();
        let mut compared = 0;
        for (spot, &player) in order.iter().enumerate() {
            for g in models(&disc, &dol, worn[player]) {
                for t in &g.textures {
                    let desk = &pack.files[&marked_name(&g, t, Mark::LowBits(spot)).unwrap()];
                    let rio = table.get(&added(&g, t, spot as u8 + 1));
                    assert!(rio.is_none() || with_look(player));
                    if let Some(rio) = rio {
                        assert_eq!(*rio, desk);
                        compared += 1;
                    }
                }
            }
        }
        eprintln!("{compared} pictures match");
        // Copy numbers cannot do this: the second DK and the second Toad want one shared file.
        eprintln!(
            "copy numbers: {}",
            build_duplicate_textures(&disc, &dol, &players)
                .err()
                .map_or("no conflict".into(), |e| e.to_string())
        );
    }
}
