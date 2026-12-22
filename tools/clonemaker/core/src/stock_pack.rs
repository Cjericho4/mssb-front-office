//! Project Rio 2.3.0 body replacements for the roster-slot tag hook.
use crate::{
    Error, Result,
    binary::Dol,
    custom_textures::{self, Painted},
    disc::Disc,
    texture::{Gpc, Texture},
};
use std::collections::{BTreeMap, BTreeSet};
use xxhash_rust::xxh64::xxh64;

/// Resolved art for a single roster slot. Empty maps select retail art.
#[derive(Default)]
pub struct Appearance {
    /// Native USA character ID.
    pub character: usize,
    /// 0x10 + 9 * team + batting slot.
    pub tag: u8,
    /// Team PNGs keyed by the near template basename.
    pub kit: BTreeMap<String, Vec<u8>>,
    /// Player PNGs override the corresponding kit entries.
    pub individual: BTreeMap<String, Vec<u8>>,
    /// Club RGBA overlays applied after both replacements, clipped to the selected base alpha.
    pub kit_overlay: BTreeMap<String, Vec<u8>>,
    /// Player RGBA overlays applied last. Both overlays must visibly affect each view.
    pub player_overlay: BTreeMap<String, Vec<u8>>,
}

/// Number of texture assignments before identical filenames are combined.
#[derive(serde::Serialize, Debug)]
pub struct Coverage {
    /// Slot tag.
    pub tag: u8,
    /// Native character ID.
    pub character: usize,
    /// Painted near assignments.
    pub near: usize,
    /// Painted distant assignments.
    pub far: usize,
    /// Unpainted near assignments restored from the clean disc.
    pub fallback_near: usize,
    /// Unpainted distant assignments restored from the clean disc.
    pub fallback_far: usize,
    /// Compare visible pixels within one character ID, ignoring exact copies at larger scales.
    pub look_id: String,
}

/// Validated output in deterministic filename order.
#[derive(Default)]
pub struct Pack {
    /// Rio basename to replacement PNG.
    pub files: BTreeMap<String, Vec<u8>>,
    /// Assignment counts in input order.
    pub coverage: Vec<Coverage>,
}

/// Load the near templates from a preflighted USA disc.
pub fn body(disc: &Disc, dol: &Dol, character: usize) -> Result<Gpc> {
    if character >= crate::constants::CHAR_NAMES.len() {
        return Err(Error::new(format!("Invalid character ID {character}")));
    }
    Gpc::new(disc.effective_body(dol, character)?)
}

fn name(g: &Gpc, t: &Texture, tag: u8) -> Result<String> {
    let mut data = t.bytes(&g.data)?;
    let (pixels, palette) = data.split_at_mut(t.size);
    *pixels
        .get_mut(7)
        .ok_or_else(|| Error::new("Truncated tagged texture".into()))? = tag;
    let palette_name = match (t.fmt, t.colours) {
        (14, 0) if t.w.is_multiple_of(8) && t.h.is_multiple_of(8) => String::new(),
        (8, 16) | (9, 256) => {
            // Rio hashes only the inclusive palette span referenced after tagging.
            let (mut low, mut high) = (255u8, 0u8);
            for &byte in pixels.iter() {
                let (a, b) = if t.fmt == 8 {
                    (byte >> 4, byte & 15)
                } else {
                    (byte, byte)
                };
                low = low.min(a).min(b);
                high = high.max(a).max(b);
            }
            format!(
                "_{:016x}",
                xxh64(&palette[2 * low as usize..2 * (high as usize + 1)], 0)
            )
        }
        _ => {
            return Err(Error::new(format!(
                "Unsupported texture format {} with {} palette entries",
                t.fmt, t.colours
            )));
        }
    };
    let mip = match g.data[t.hdr + 14] {
        0 | 1 => "",
        2..=5 => "_m",
        _ => return Err(Error::new("Invalid GX minification filter".into())),
    };
    Ok(format!(
        "tex1_{}x{}{mip}_{:016x}{palette_name}_{}.png",
        t.w,
        t.h,
        xxh64(pixels, 0),
        t.fmt
    ))
}

fn validate(t: &Texture, key: &str, png: &[u8]) -> Result<Vec<u8>> {
    let info = png::Decoder::new(std::io::Cursor::new(png))
        .read_info()
        .map_err(|_| Error::new(format!("Invalid PNG {key}")))?;
    let (w, h) = info.info().size();
    if ![1, 2, 4, 8, 16]
        .into_iter()
        .any(|s| (w as usize, h as usize) == (s * t.w, s * t.h))
        || info.info().animation_control.is_some()
    {
        return Err(Error::new(format!(
            "{key} needs a static PNG at 1, 2, 4, 8 or 16 times the template dimensions"
        )));
    }
    Ok(custom_textures::decode_png(png, key)?.2)
}

fn insert(pack: &mut Pack, key: String, png: &[u8]) -> Result<()> {
    if let Some(previous) = pack.files.get(&key) {
        if previous != png
            && custom_textures::decode_png(previous, &key)?
                != custom_textures::decode_png(png, &key)?
        {
            return Err(Error::new(format!(
                "Conflicting artwork for shared Rio texture {key}"
            )));
        }
    } else {
        pack.files.insert(key, png.to_vec());
    }
    Ok(())
}

// GX CMPR uses a 5:3 blend and stores the midpoint RGB even under zero alpha.
// Studio previews use the DXT1 convention instead.
fn clean_pixels(g: &Gpc, t: &Texture) -> Result<Vec<u8>> {
    let data = t.bytes(&g.data)?;
    if t.fmt != 14 {
        let mut pixels = crate::texture_encode::decode_texture_rgba(&data, t)?;
        if t.tlut_fmt == 2 {
            for px in pixels.as_chunks_mut::<4>().0 {
                let a = px[3] >> 5;
                px[3] = (a << 5) | (a << 2) | (a >> 1);
            }
        }
        return Ok(pixels);
    }
    let mut out = vec![0; t.w * t.h * 4];
    for (block, b) in data.as_chunks::<8>().0.iter().enumerate() {
        let a = u16::from_be_bytes([b[0], b[1]]);
        let c = u16::from_be_bytes([b[2], b[3]]);
        let first = crate::texture::rgb565(a);
        let second = crate::texture::rgb565(c);
        let blend = |weight: u16| -> [u8; 3] {
            std::array::from_fn(|i| {
                ((weight * first[i] as u16 + (8 - weight) * second[i] as u16) >> 3) as u8
            })
        };
        let colors = [
            first,
            second,
            blend(if a > c { 5 } else { 4 }),
            blend(if a > c { 3 } else { 4 }),
        ];
        let x = block / 4 % (t.w / 8) * 8 + block % 2 * 4;
        let y = block / 4 / (t.w / 8) * 8 + (block / 2) % 2 * 4;
        for row in 0..4 {
            for col in 0..4 {
                let k = ((b[4 + row] >> (6 - 2 * col)) & 3) as usize;
                let offset = 4 * ((y + row) * t.w + x + col);
                out[offset..offset + 3].copy_from_slice(&colors[k]);
                out[offset + 3] = if k == 3 && a <= c { 0 } else { 255 };
            }
        }
    }
    Ok(out)
}

struct Layer {
    width: usize,
    pixels: Vec<u8>,
}

impl Layer {
    fn from_png(template: &Texture, key: &str, png: &[u8]) -> Result<Self> {
        let pixels = validate(template, key, png)?;
        let width = u32::from_be_bytes(png[16..20].try_into().unwrap()) as usize;
        Ok(Self { width, pixels })
    }

    fn sample(&self, x: usize, y: usize, width: usize) -> [u8; 4] {
        let scale = width / self.width;
        self.pixels.as_chunks::<4>().0[(y / scale) * self.width + x / scale]
    }
}

// Straight RGBA8, clipped to the base alpha. Round once per layer.
fn paint(base: [u8; 4], ink: [u8; 4]) -> [u8; 4] {
    if base[3] == 0 {
        return base;
    }
    let a = u16::from(ink[3]);
    let mut out = base;
    for i in 0..3 {
        out[i] = ((u16::from(ink[i]) * a + u16::from(base[i]) * (255 - a) + 127) / 255) as u8;
    }
    out
}

// An exact nearest-neighbor copy can change color only on source pixel boundaries.
// The greatest common divisor of all such boundaries is the largest uniform scale.
fn visible_digest(width: usize, mut rgba: Vec<u8>) -> u64 {
    fn gcd(mut a: usize, mut b: usize) -> usize {
        while b != 0 {
            (a, b) = (b, a % b);
        }
        a
    }
    let pixels = rgba.as_chunks_mut::<4>().0;
    let height = pixels.len() / width;
    let mut scale = gcd(width, height);
    for i in 0..pixels.len() {
        if pixels[i][3] == 0 {
            pixels[i] = [0; 4];
        }
        if scale == 1 {
            continue;
        }
        let x = i % width;
        if x != 0 && pixels[i] != pixels[i - 1] {
            scale = gcd(scale, x);
        }
        if i >= width && pixels[i] != pixels[i - width] {
            scale = gcd(scale, i / width);
        }
    }
    let w = width / scale;
    let h = height / scale;
    if scale > 1 {
        for y in 0..h {
            for x in 0..w {
                pixels[y * w + x] = pixels[(y * width + x) * scale];
            }
        }
    }
    xxh64(&rgba[..4 * w * h], w as u64)
}

fn resolve(p: &Appearance, template: &Texture, model: &Gpc, t: &Texture) -> Result<(Vec<u8>, u64)> {
    let key = custom_textures::file_name(template);
    let replacement = p.individual.get(&key).or_else(|| p.kit.get(&key));
    let layer = |map: &BTreeMap<String, Vec<u8>>| {
        map.get(&key)
            .map(|png| Layer::from_png(template, &key, png))
            .transpose()
    };
    let club = layer(&p.kit_overlay)?;
    let player = layer(&p.player_overlay)?;
    let base = if let Some(png) = replacement {
        let image = Layer::from_png(template, &key, png)?;
        if club.is_none() && player.is_none() {
            return Ok((png.clone(), visible_digest(image.width, image.pixels)));
        }
        image
    } else {
        Layer {
            width: t.w,
            pixels: clean_pixels(model, t)?,
        }
    };
    let width = club
        .iter()
        .chain(&player)
        .map(|l| l.width)
        .fold(base.width, usize::max);
    if !width.is_multiple_of(base.width) {
        return Err(Error::new(format!(
            "The distant model does not scale evenly for {key}"
        )));
    }
    let height = width / template.w * template.h;
    let mut result = Vec::with_capacity(width * height * 4);
    let mut club_visible = club.is_none();
    let mut player_visible = player.is_none();
    for y in 0..height {
        for x in 0..width {
            let original = base.sample(x, y, width);
            let team = club
                .as_ref()
                .map_or(original, |l| paint(original, l.sample(x, y, width)));
            let mark = player.as_ref().map_or([0; 4], |l| l.sample(x, y, width));
            let final_pixel = paint(team, mark);
            club_visible |= final_pixel != paint(original, mark);
            player_visible |= final_pixel != team;
            result.extend_from_slice(&final_pixel);
        }
    }
    if !club_visible || !player_visible {
        let which = if !club_visible { "Team" } else { "Player" };
        return Err(Error::new(format!(
            "{which} overlay on {key} has no visible effect at {}x{} for tag {:#x}. Check opacity, overlap and the base silhouette.",
            t.w, t.h, p.tag
        )));
    }
    Ok((
        custom_textures::rgba_png(width, height, &result)?,
        visible_digest(width, result),
    ))
}

/// Build replacements without writing a disc or a pack directory.
/// Callers validate the disc and resolve team, player and side selections first.
/// Keep near template names for all static PNGs. Use 1, 2, 4, 8 or 16 times their dimensions.
/// Overlays use integer nearest-neighbor expansion to the largest selected layer.
/// Blend RGB in byte space and keep the original base alpha, including partial transparency.
/// CI names match only the disc palette. Runtime palette changes can miss them.
pub fn build(disc: &Disc, dol: &Dol, players: &[Appearance]) -> Result<Pack> {
    build_range(disc, dol, players, 0x10)
}

fn build_range(disc: &Disc, dol: &Dol, players: &[Appearance], base: u8) -> Result<Pack> {
    let mut pack = Pack::default();
    let mut tags = BTreeSet::new();
    for p in players {
        let Appearance { character, tag, .. } = *p;
        if !(base..=base + 17).contains(&tag) || !tags.insert(tag) {
            return Err(Error::new(format!(
                "Invalid or repeated roster tag {tag:#x}"
            )));
        }
        let near = body(disc, dol, character)?;
        let far = Gpc::new(disc.load_subfile(dol, character * 19 + 1)?)?;
        let mut selected = BTreeMap::new();
        for key in p
            .kit
            .keys()
            .chain(p.individual.keys())
            .chain(p.kit_overlay.keys())
            .chain(p.player_overlay.keys())
        {
            let t = near
                .textures
                .iter()
                .find(|t| custom_textures::file_name(t) == *key)
                .ok_or_else(|| {
                    Error::new(format!("No template {key} for character {character}"))
                })?;
            if selected.insert(t.index, t.index).is_none()
                && p.individual.contains_key(key)
                && let Some(kit) = p.kit.get(key)
            {
                validate(t, key, kit)?;
            }
        }
        let mut distant = BTreeMap::new();
        if !selected.is_empty() {
            let plan = Painted::plan(&near, &far)?;
            for &index in selected.keys() {
                let before = distant.len();
                for &(target, source, _) in &plan {
                    if source == index {
                        distant.insert(target, index);
                    }
                }
                if before == distant.len() {
                    return Err(Error::new(format!(
                        "No verified distant texture for character {character}, {}",
                        custom_textures::file_name(&near.textures[index])
                    )));
                }
            }
        }
        let mut look = xxhash_rust::xxh64::Xxh64::new(0);
        for (model, edits) in [(&near, &selected), (&far, &distant)] {
            for t in &model.textures {
                let key = name(model, t, tag)?;
                let (png, digest) = if let Some(&index) = edits.get(&t.index) {
                    resolve(p, &near.textures[index], model, t)?
                } else {
                    let rgba = clean_pixels(model, t)?;
                    (
                        custom_textures::rgba_png(t.w, t.h, &rgba)?,
                        visible_digest(t.w, rgba),
                    )
                };
                insert(&mut pack, key, &png)?;
                look.update(&digest.to_be_bytes());
            }
        }
        pack.coverage.push(Coverage {
            character,
            tag,
            near: selected.len(),
            far: distant.len(),
            fallback_near: near.textures.len() - selected.len(),
            fallback_far: far.textures.len() - distant.len(),
            look_id: format!("{:016x}", look.digest()),
        });
    }
    Ok(pack)
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, path::Path};

    fn pngs(dir: &Path) -> BTreeMap<String, Vec<u8>> {
        fs::read_dir(dir)
            .unwrap()
            .map(|x| x.unwrap().path())
            .filter(|p| p.extension().is_some_and(|e| e == "png"))
            .map(|p| {
                (
                    p.file_name().unwrap().to_str().unwrap().to_owned(),
                    fs::read(p).unwrap(),
                )
            })
            .collect()
    }

    #[test]
    #[ignore = "requires local retail extraction and Christmas fixtures"]
    fn christmas() {
        let d = Disc::folder(std::env::var("USA_DISC").unwrap()).unwrap();
        let dol = Dol::new(d.system("main.dol").unwrap()).unwrap();
        let root = std::path::PathBuf::from(std::env::var("XMAS_KIT").unwrap());
        let mut players = vec![];
        let mut expected = BTreeMap::new();
        for (i, (character, folder)) in [
            (2, "1_dk_a"),
            (3, "2_diddy"),
            (2, "3_dk_b"),
            (39, "4_dixie"),
            (2, "5_dk_c"),
            (1, "6_luigi"),
            (40, "7_goomba"),
            (5, "8_daisy"),
            (6, "9_yoshi"),
        ]
        .into_iter()
        .enumerate()
        {
            players.push(Appearance {
                character,
                tag: 0xa0 + i as u8,
                individual: pngs(&root.join("art").join(folder)),
                ..Default::default()
            });
            expected.extend(pngs(
                &root.join("dist/TexturePacks/Christmas League").join(folder),
            ));
        }
        let shared = players[0].individual.keys().next().unwrap().clone();
        let alternate = players[2].individual[&shared].clone();
        players[0].kit.insert(shared, alternate);
        players[1].kit = std::mem::take(&mut players[1].individual);
        assert!(build(&d, &dol, &players).is_err());
        let result = build_range(&d, &dol, &players, 0xa0).unwrap();
        assert_eq!(
            result
                .coverage
                .iter()
                .map(|c| c.near + c.far)
                .sum::<usize>(),
            70
        );
        assert_eq!(expected.len(), 38);
        for (key, png) in expected {
            assert!(
                custom_textures::decode_png(&result.files[&key], &key).unwrap()
                    == custom_textures::decode_png(&png, &key).unwrap(),
                "{key}"
            );
        }
        for p in &mut players {
            p.tag -= 0x90;
        }
        for (i, character) in [2, 2, 0, 4, 12, 15, 29, 37, 40].into_iter().enumerate() {
            players.push(Appearance {
                character,
                tag: 0x19 + i as u8,
                ..Default::default()
            });
        }
        let start = std::time::Instant::now();
        let pack = build(&d, &dol, &players).unwrap();
        eprintln!(
            "18 slots: {} PNGs, {} bytes, {:?}",
            pack.files.len(),
            pack.files.values().map(Vec::len).sum::<usize>(),
            start.elapsed()
        );
        assert_eq!(pack.coverage[9].look_id, pack.coverage[10].look_id);
        assert_ne!(pack.coverage[0].look_id, pack.coverage[2].look_id);
        assert_ne!(pack.coverage[0].look_id, pack.coverage[9].look_id);
        for c in &pack.coverage {
            assert!(c.fallback_near > 0 && c.fallback_far > 0);
        }
    }
    fn fixture(fmt: u8, colours: usize) -> Gpc {
        let mut data = vec![0; 128 + 2 * colours];
        data[0..4].copy_from_slice(&16u32.to_be_bytes());
        let end = data.len() as u32;
        data[4..8].copy_from_slice(&end.to_be_bytes());
        data[17] = 1;
        data[23] = 44;
        data[27] = 112;
        data[29] = 8;
        data[31] = 8;
        data[43] = fmt;
        data[44..46].copy_from_slice(&(colours as u16).to_be_bytes());
        data[46] = 1;
        data[60..124].fill(0x44);
        for (i, b) in data[128..].iter_mut().enumerate() {
            *b = i as u8;
        }
        Gpc::new(data).unwrap()
    }

    #[test]
    fn tagged_mip_only_hashes_level_zero() {
        let mut g = fixture(14, 0);
        g.data[34] = 2;
        let mut pixels = [0x44; 32];
        pixels[7] = 0xa1;
        assert_eq!(
            name(&g, &g.textures[0], 0xa1).unwrap(),
            format!("tex1_8x8_m_{:016x}_14.png", xxh64(&pixels, 0))
        );
        assert_eq!(g.data[67], 0x44);
        assert_ne!(
            name(&g, &g.textures[0], 0xa0).unwrap(),
            name(&g, &g.textures[0], 0xa1).unwrap()
        );
    }

    #[test]
    fn tagged_indices_select_the_exact_palette_range() {
        for (fmt, colours, range) in [(8, 16, 4..22), (9, 256, 136..326)] {
            let g = fixture(fmt, colours);
            let mut pixels = vec![0x44; g.textures[0].size];
            pixels[7] = 0xa2;
            assert_eq!(
                name(&g, &g.textures[0], 0xa2).unwrap(),
                format!(
                    "tex1_8x8_{:016x}_{:016x}_{fmt}.png",
                    xxh64(&pixels, 0),
                    xxh64(&g.data[128..][range], 0)
                )
            );
        }
    }

    #[test]
    fn original_fallback_preserves_gx_blends_and_palette_alpha() {
        let mut g = fixture(14, 0);
        g.data[60..68].copy_from_slice(&[0xf8, 0, 0, 0, 0xaa, 0xaa, 0xaa, 0xaa]);
        g.data[68..76].copy_from_slice(&[0, 0, 0xf8, 0, 0xff, 0xff, 0xff, 0xff]);
        let rgba = clean_pixels(&g, &g.textures[0]).unwrap();
        assert_eq!(&rgba[96..100], &[159, 0, 0, 255]);
        assert_eq!(&rgba[16..20], &[127, 0, 0, 0]);
        let mut g = fixture(8, 16);
        g.textures[0].tlut_fmt = 2;
        g.data[136..138].copy_from_slice(&[0x2f, 0x00]);
        let rgba = clean_pixels(&g, &g.textures[0]).unwrap();
        assert_eq!(&rgba[..4], &[255, 0, 0, 73]);
    }
    #[test]
    fn aliases_and_scaled_art() {
        let g = fixture(14, 0);
        let mut p = Pack::default();
        let image = |w, h, v| custom_textures::rgba_png(w, h, &vec![v; w * h * 4]).unwrap();
        let png = image(64, 64, 255);
        let key = "t00_8x8.png";
        validate(&g.textures[0], key, &png).unwrap();
        for invalid in [image(24, 24, 0), image(8, 16, 0), vec![1, 2, 3]] {
            assert!(validate(&g.textures[0], key, &invalid).is_err());
        }
        insert(&mut p, key.into(), &png).unwrap();
        insert(&mut p, key.into(), &png).unwrap();
        assert!(insert(&mut p, key.into(), &image(64, 64, 0)).is_err());
        assert_eq!(p.files.len(), 1);
        assert_eq!(p.files[key], png);
    }

    #[test]
    #[ignore = "requires local retail extraction"]
    fn retail_models() {
        let d = Disc::folder(std::env::var("USA_DISC").unwrap()).unwrap();
        let dol = Dol::new(d.system("main.dol").unwrap()).unwrap();
        for c in 0..crate::constants::CHAR_NAMES.len() {
            let near = body(&d, &dol, c).unwrap();
            let track = Gpc::new(d.load_subfile(&dol, c * 19).unwrap()).unwrap();
            let far = Gpc::new(d.load_subfile(&dol, c * 19 + 1).unwrap()).unwrap();
            let names = |g: &Gpc| {
                g.textures
                    .iter()
                    .map(|t| name(g, t, 0x10).unwrap())
                    .collect::<Vec<_>>()
            };
            assert_eq!(names(&near), names(&track), "character {c}");
            let pack = build(
                &d,
                &dol,
                &[Appearance {
                    character: c,
                    tag: 0x10,
                    ..Default::default()
                }],
            )
            .unwrap();
            assert_eq!(pack.coverage[0].fallback_near, near.textures.len());
            assert_eq!(pack.coverage[0].fallback_far, far.textures.len());
            for g in [&near, &far] {
                for t in &g.textures {
                    let key = name(g, t, 0x10).unwrap();
                    if t.fmt == 8 {
                        eprintln!("CI4 {c} {}", t.index);
                    }
                    if c == 2 && t.index == 8 {
                        eprintln!("DK t08 tags 10/21: {key} {}", name(g, t, 0x21).unwrap());
                    }
                    assert!(
                        custom_textures::decode_png(&pack.files[&key], &key)
                            .unwrap()
                            .2
                            == clean_pixels(g, t).unwrap()
                    );
                }
            }
        }
    }

    #[test]
    fn layered_marks_follow_the_player_across_kits() {
        let g = fixture(14, 0);
        let t = &g.textures[0];
        let key = custom_textures::file_name(t);
        let png = |color: [u8; 4]| custom_textures::rgba_png(8, 8, &color.repeat(64)).unwrap();
        let mark = |color: [u8; 4]| {
            let mut pixels = vec![0; 16 * 16 * 4];
            pixels[..4].copy_from_slice(&color);
            custom_textures::rgba_png(16, 16, &pixels).unwrap()
        };
        let render = |p: &Appearance| {
            let (out, digest) = resolve(p, t, &g, t).unwrap();
            let (w, h, rgba) = custom_textures::decode_png(&out, &key).unwrap();
            assert_eq!((w, h), (16, 16));
            (rgba, digest)
        };
        let mut p = Appearance::default();
        p.kit.insert(key.clone(), png([0, 0, 200, 127]));
        p.kit_overlay.insert(key.clone(), png([200, 0, 0, 128]));
        p.player_overlay.insert(key.clone(), mark([0, 255, 0, 255]));
        let (first, a) = render(&p);
        assert_eq!(&first[..8], &[0, 255, 0, 127, 100, 0, 100, 127]);
        p.player_overlay
            .insert(key.clone(), mark([255, 255, 0, 255]));
        let (second, b) = render(&p);
        assert_ne!(a, b);
        assert_eq!(&first[4..], &second[4..]);
        p.kit.insert(key.clone(), png([0, 200, 0, 127]));
        let (traded, c) = render(&p);
        assert_ne!(b, c);
        assert_eq!(&traded[..4], &second[..4]);
        assert_eq!(&traded[4..8], &[100, 100, 0, 127]);
        p.individual.insert(key.clone(), png([0, 0, 200, 127]));
        assert_eq!(render(&p).0, second);
        assert_eq!(paint([20, 30, 40, 0], [1, 2, 3, 255]), [20, 30, 40, 0]);
    }

    #[test]
    fn no_hidden_or_empty_overlays() {
        let g = fixture(14, 0);
        let t = &g.textures[0];
        let key = custom_textures::file_name(t);
        let mut p = Appearance::default();
        let solid = |color: [u8; 4]| custom_textures::rgba_png(8, 8, &color.repeat(64)).unwrap();
        p.kit_overlay.insert(key.clone(), solid([255, 0, 0, 255]));
        assert!(resolve(&p, t, &g, t).is_ok());
        for alpha in [0, 255] {
            p.player_overlay
                .insert(key.clone(), solid([0, 255, 0, alpha]));
            assert!(resolve(&p, t, &g, t).is_err());
        }
        p.player_overlay.clear();
        p.individual.insert(key.clone(), solid([10, 20, 30, 0]));
        assert!(resolve(&p, t, &g, t).is_err());
    }

    #[test]
    fn compare_visible_pixels_across_transparency_and_exact_scaling() {
        let simple = [
            [10, 20, 30, 255],
            [40, 50, 60, 0],
            [10, 20, 30, 127],
            [70, 80, 90, 1],
            [10, 20, 30, 255],
            [80, 90, 100, 0],
        ];
        let digest = visible_digest(3, simple.as_flattened().to_vec());
        for scale in [1, 2, 3, 4, 8, 16] {
            let mut large = vec![];
            for y in 0..2 * scale {
                for x in 0..3 * scale {
                    let mut px = simple[(y / scale) * 3 + x / scale];
                    if px[3] == 0 {
                        px[0] = x as u8;
                        px[1] = y as u8;
                    }
                    large.extend_from_slice(&px);
                }
            }
            assert_eq!(visible_digest(3 * scale, large.clone()), digest);
            large[0] += 1;
            assert_ne!(visible_digest(3 * scale, large), digest);
        }
        assert_ne!(visible_digest(2, simple.as_flattened().to_vec()), digest);
    }

    #[test]
    fn replacement_bytes_stay_distinct_when_the_looks_match() {
        let g = fixture(14, 0);
        let t = &g.textures[0];
        let key = custom_textures::file_name(t);
        let replacement = |scale: usize, value: u8| {
            let mut p = Appearance::default();
            let mut rgba = [value, 10, 10, 0].repeat(64 * scale * scale);
            rgba[..32 * scale * scale * 4]
                .copy_from_slice(&[0, 80, 0, 255].repeat(32 * scale * scale));
            let png = custom_textures::rgba_png(8 * scale, 8 * scale, &rgba).unwrap();
            p.individual.insert(key.clone(), png.clone());
            let (stored, look) = resolve(&p, t, &g, t).unwrap();
            assert_eq!(stored, png);
            (stored, look)
        };
        let a = replacement(1, 1);
        let b = replacement(4, 2);
        assert_ne!(a.0, b.0);
        assert_eq!(a.1, b.1);
    }
}
