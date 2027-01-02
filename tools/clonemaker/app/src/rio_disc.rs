//! Rio's own test whether a disc is the original game. Rio 2.3.1 and later refuse a Game Mode without it.
//! It counts every file, its name and its size, the program and the disc header. It leaves out the unused parts and
//! where things are on the disc, so a trimmed copy is still an original.
//! Read in Rio 2.3.2: DiscIO/RioGameHash.cpp and VolumeGC::GetSyncHash.
use mssb_clone_core::binary::{dol_size, fst_entries, u32_at};
use sha1::{Digest, Sha1};
use std::io::{self, ErrorKind, Read, Seek, SeekFrom};

/// VANILLA_GAME_HASH in Rio
const ORIGINAL: [u8; 20] = [
    0x71, 0x44, 0x5b, 0x8b, 0x88, 0x35, 0xf9, 0x26, 0x9d, 0x63, 0x55, 0x89, 0x22, 0xf7, 0x45, 0xb8,
    0x46, 0x63, 0xde, 0x77,
];
// More than any GameCube disc has. A damaged file must not keep the app busy for hours.
const MAX_BYTES: u64 = 2 << 30;
const MAX_TABLE: u32 = 16 << 20;

/// Reads the whole game once. An error means that the file could not be read, not that it is wrong.
pub(crate) fn is_original(disc: &mut (impl Read + Seek)) -> io::Result<bool> {
    match game_hash(disc) {
        Ok(hash) => Ok(hash == ORIGINAL),
        // The file ends too early, or its tables make no sense.
        Err(e) if [ErrorKind::UnexpectedEof, ErrorKind::InvalidData].contains(&e.kind()) => {
            Ok(false)
        }
        Err(e) => Err(e),
    }
}

fn wrong<T>(_: T) -> io::Error {
    ErrorKind::InvalidData.into()
}

fn read(disc: &mut (impl Read + Seek), offset: u32, size: usize) -> io::Result<Vec<u8>> {
    let mut bytes = vec![0; size];
    disc.seek(SeekFrom::Start(offset.into()))?;
    disc.read_exact(&mut bytes)?;
    Ok(bytes)
}

/// Adds a part of the disc. `left` is how much may still be read.
fn add(
    disc: &mut (impl Read + Seek),
    sha: &mut Sha1,
    offset: u32,
    size: u64,
    left: &mut u64,
) -> io::Result<()> {
    *left = left.checked_sub(size).ok_or_else(|| wrong(()))?;
    disc.seek(SeekFrom::Start(offset.into()))?;
    let mut buffer = vec![0; size.min(1 << 20) as usize];
    let mut size = size as usize;
    while size > 0 {
        let part = size.min(buffer.len());
        disc.read_exact(&mut buffer[..part])?;
        sha.update(&buffer[..part]);
        size -= part;
    }
    Ok(())
}

fn game_hash(disc: &mut (impl Read + Seek)) -> io::Result<[u8; 20]> {
    let mut left = MAX_BYTES;
    let mut header = read(disc, 0, 0x440)?;
    let word = |at| u32_at(&header, at).map_err(wrong);
    let (program, table, table_size) = (word(0x420)?, word(0x424)?, word(0x428)?);
    if table_size > MAX_TABLE {
        return Err(wrong(()));
    }
    // Where the program and the table are, and the notes of a tool that trims discs
    header[0x200..0x21c].fill(0);
    header[0x420..0x428].fill(0);
    let mut sync = Sha1::new();
    sync.update(&header);

    let loader = read(disc, 0x2440, 0x20)?;
    let [code, trailer] = [0x14, 0x18].map(|at| u32_at(&loader, at).map(u64::from));
    let loader = 0x20 + code.map_err(wrong)? + trailer.map_err(wrong)?;
    add(disc, &mut sync, 0x440, 0x2000 + loader, &mut left)?;

    let size = dol_size(&read(disc, program, 0x100)?).map_err(wrong)?;
    add(disc, &mut sync, program, size as u64, &mut left)?;

    let entries = fst_entries(&read(disc, table, table_size as usize)?).map_err(wrong)?;
    // The folders around an entry: where each ends, and its path
    let mut folders: Vec<(usize, String)> = Vec::new();
    let mut banner = None;
    for e in entries.iter().skip(1) {
        while folders.last().is_some_and(|(end, _)| e.index >= *end) {
            folders.pop();
        }
        let path = format!("{}/{}", folders.last().map_or("", |f| &f.1), e.name);
        sync.update(path.as_bytes());
        sync.update([0]);
        if e.directory {
            if folders.len() > 32 {
                return Err(wrong(()));
            }
            folders.push((e.size as usize, path));
        } else {
            sync.update(e.size.to_be_bytes());
            if folders.is_empty() && e.name.eq_ignore_ascii_case("opening.bnr") {
                banner = banner.or(Some(e));
            }
        }
    }
    if let Some(banner) = banner {
        add(
            disc,
            &mut sync,
            banner.offset,
            banner.size.into(),
            &mut left,
        )?;
    }

    let mut game = Sha1::new();
    game.update(sync.finalize());
    for e in entries.iter().skip(1).filter(|e| !e.directory) {
        add(disc, &mut game, e.offset, e.size.into(), &mut left)?;
    }
    Ok(game.finalize().into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use mssb_clone_core::binary::put_u32;
    use std::io::Cursor;

    /// The made-up disc of Rio's own tests (UnitTests/DiscIO/FakeGameDisc.h).
    struct Fake {
        program: usize,
        reversed: bool,
        files: [Vec<u8>; 3],
    }
    impl Fake {
        fn new() -> Self {
            Self {
                program: 0x3000,
                reversed: false,
                files: [
                    vec![0x22; 0x123],
                    vec![0x33; 0x80],
                    vec![0x44; 0x400000 + 0x321],
                ],
            }
        }
        fn build(&self) -> Vec<u8> {
            let mut disc = vec![0; self.program];
            disc[..6].copy_from_slice(b"GYQE01");
            put_u32(&mut disc, 0x1c, 0xC2339F3D).unwrap();
            put_u32(&mut disc, 0x2440 + 0x14, 0x20).unwrap();
            let append = |disc: &mut Vec<u8>, data: &[u8]| {
                disc.resize(disc.len().next_multiple_of(0x20), 0);
                disc.extend(data);
                (disc.len() - data.len()) as u32
            };
            let mut dol = vec![0; 0x100];
            put_u32(&mut dol, 0, 0x100).unwrap();
            put_u32(&mut dol, 0x90, 0x40).unwrap();
            dol.extend([0x11; 0x40]);
            let program = append(&mut disc, &dol);
            let mut at = [0; 3];
            let order = if self.reversed { [2, 1, 0] } else { [0, 1, 2] };
            for i in order {
                at[i] = append(&mut disc, &self.files[i]);
            }
            let size = self.files.each_ref().map(|f| f.len() as u32);
            let (mut table, mut names) = (Vec::new(), Vec::new());
            for (folder, name, offset, size) in [
                (true, "", 0, 5),
                (false, "aaaa.dat", at[0], size[0]),
                (true, "snd", 0, 4),
                (false, "music.adp", at[1], size[1]),
                (false, "ZZZZ.dat", at[2], size[2]),
            ] {
                let word = u32::from(folder) << 24 | names.len() as u32;
                table.extend([word, offset, size].iter().flat_map(|w| w.to_be_bytes()));
                names.extend(name.bytes().chain([0]));
            }
            table.extend(names);
            let offset = append(&mut disc, &table);
            for (at, value) in [
                (0x420, program),
                (0x424, offset),
                (0x428, table.len() as u32),
                (0x42c, table.len() as u32),
            ] {
                put_u32(&mut disc, at, value).unwrap();
            }
            disc
        }
    }

    fn hash(disc: Vec<u8>) -> io::Result<String> {
        let hash = game_hash(&mut Cursor::new(disc))?;
        Ok(hash.iter().map(|b| format!("{b:02x}")).collect())
    }

    #[test]
    fn same_answer_as_rio() {
        // The value in Rio's own test, RioGameHash.HashIsStable
        let expected = "c32156d2274f2c81a6d5a8f3c1f79a8f454baa21";
        assert_eq!(hash(Fake::new().build()).unwrap(), expected);
        // Another place for everything, and unused bytes at the end
        let mut moved = Fake::new();
        moved.program = 0x8000;
        moved.reversed = true;
        let mut disc = moved.build();
        disc.extend([0xff; 999]);
        assert_eq!(hash(disc).unwrap(), expected);
    }

    #[test]
    fn every_used_byte_counts() {
        let original = hash(Fake::new().build()).unwrap();
        for (file, byte) in [(0, 0), (0, 0x122), (1, 0x40), (2, 0x3fffff), (2, 0x400320)] {
            let mut fake = Fake::new();
            fake.files[file][byte] ^= 1;
            assert_ne!(hash(fake.build()).unwrap(), original);
        }
        // The header, the loader, the program and a name in the table
        let disc = Fake::new().build();
        let name = disc.windows(8).position(|w| w == b"ZZZZ.dat").unwrap();
        for at in [7, 0x2440 + 0x20, 0x3000 + 0x110, name] {
            let mut changed = disc.clone();
            changed[at] ^= 1;
            assert_ne!(hash(changed).unwrap(), original, "{at:#x}");
        }
    }

    #[test]
    fn damaged_discs_are_not_original() {
        let disc = Fake::new().build();
        let no = |disc: Vec<u8>| !is_original(&mut Cursor::new(disc)).unwrap();
        assert!(no(disc.clone()), "a made-up disc");
        for length in [0, 0x430, 0x2500, 0x3050, disc.len() - 5] {
            assert!(no(disc[..length].to_vec()), "{length:#x}");
        }
        let table = u32_at(&disc, 0x424).unwrap() as usize;
        for (at, value) in [
            (0x420, u32::MAX),
            (0x424, u32::MAX),
            (0x428, u32::MAX),
            (0x428, 0),
            (0x2440 + 0x14, u32::MAX),
            (table + 8, u32::MAX),
            (table + 12, 0xffffff),
            (table + 4 * 12 + 8, u32::MAX),
        ] {
            let mut bad = disc.clone();
            put_u32(&mut bad, at, value).unwrap();
            assert!(no(bad), "{at:#x}");
        }
    }

    /// Moves everything together, as tools that trim discs do, and leaves out the unused parts.
    fn trim(disc: &[u8]) -> Vec<u8> {
        let word = |at| u32_at(disc, at).unwrap() as usize;
        let (program, table, size) = (word(0x420), word(0x424), word(0x428));
        let loader = 0x2460 + word(0x2454) + word(0x2458);
        let mut out = disc[..loader].to_vec();
        let mut fst = disc[table..table + size].to_vec();
        let mut put = |bytes: &[u8]| {
            out.resize(out.len().next_multiple_of(0x8000), 0);
            out.extend(bytes);
            (out.len() - bytes.len()) as u32
        };
        let end = program + dol_size(&disc[program..]).unwrap();
        let program = put(&disc[program..end]);
        for e in fst_entries(&disc[table..table + size]).unwrap() {
            if !e.directory {
                let at = e.offset as usize;
                let offset = put(&disc[at..at + e.size as usize]);
                put_u32(&mut fst, e.index * 12 + 4, offset).unwrap();
            }
        }
        let table = put(&fst);
        put_u32(&mut out, 0x420, program).unwrap();
        put_u32(&mut out, 0x424, table).unwrap();
        out
    }

    #[test]
    #[ignore = "uses the owner's retail disc"]
    fn knows_the_original_disc_and_a_trimmed_copy() {
        let base = std::env::var_os("MSSB_TOURNAMENT_BASE").expect("retail ISO");
        let disc = std::fs::read(base).unwrap();
        assert!(is_original(&mut Cursor::new(&disc)).unwrap());
        let mut trimmed = trim(&disc);
        println!("{} bytes, trimmed {}", disc.len(), trimmed.len());
        drop(disc);
        assert!(is_original(&mut Cursor::new(&trimmed)).unwrap());
        let last = trimmed.len() / 2;
        trimmed[last] ^= 1;
        assert!(!is_original(&mut Cursor::new(&trimmed)).unwrap());
    }
}
