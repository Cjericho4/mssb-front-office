//! Which paths lead somewhere else. Every check of a Rio folder uses this one rule.
//!
//! On Windows, a "reparse point" can be a redirect or only a note for a driver. OneDrive marks its folders and
//! files that way, and they redirect nowhere. Windows tells the two apart by a bit in the tag, "name surrogate":
//! symbolic links, junctions and mount points have it, OneDrive's tags do not. Rust's `is_symlink` tests exactly
//! this bit (library/std/src/sys/fs/windows.rs, `FileType::new`), and `is_dir` and `is_file` are false for a link.
use std::{
    fs::{self, File, Metadata},
    path::Path,
};

pub(crate) const CLOUD: &str = "This file is only in the cloud, and Windows could not download it. In File Explorer, right-click Rio's folder and choose “Always keep on this device”. Then try again.";

/// Takes the answer of `symlink_metadata`, or of an open file.
pub(crate) fn is_link(meta: &Metadata) -> bool {
    meta.is_symlink()
}

/// The content is not on this computer. Reading it makes OneDrive download it, or fails.
#[cfg(windows)]
fn in_cloud(meta: &Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    use windows_sys::Win32::Storage::FileSystem::{
        FILE_ATTRIBUTE_OFFLINE, FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS, FILE_ATTRIBUTE_RECALL_ON_OPEN,
    };
    meta.file_attributes()
        & (FILE_ATTRIBUTE_OFFLINE
            | FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS
            | FILE_ATTRIBUTE_RECALL_ON_OPEN)
        != 0
}
#[cfg(not(windows))]
fn in_cloud(_: &Metadata) -> bool {
    false
}

/// To explain why something could not be read. Only Windows says this.
pub(crate) fn only_in_cloud(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|m| in_cloud(&m))
}

/// Opens a file for reading and never follows a link, also if somebody puts one there just now.
#[cfg(any(target_os = "linux", target_os = "macos"))]
pub(crate) fn open(path: &Path) -> Option<File> {
    use rustix::fs::{open, openat, Mode, OFlags};
    let flags = OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::CLOEXEC | OFlags::NONBLOCK;
    let mut dir = open("/", flags | OFlags::DIRECTORY, Mode::empty()).ok()?;
    for name in path.parent()?.strip_prefix("/").ok()?.iter() {
        dir = openat(&dir, name, flags | OFlags::DIRECTORY, Mode::empty()).ok()?;
    }
    Some(
        openat(&dir, path.file_name()?, flags, Mode::empty())
            .ok()?
            .into(),
    )
}

/// The same on Windows, for the file itself.
#[cfg(windows)]
pub(crate) fn open(path: &Path) -> Option<File> {
    use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
    use windows_sys::Win32::Storage::FileSystem::{
        FILE_ATTRIBUTE_REPARSE_POINT, FILE_FLAG_OPEN_REPARSE_POINT, FILE_SHARE_READ,
        FILE_SHARE_WRITE,
    };
    let mut itself = File::options();
    itself.read(true).custom_flags(FILE_FLAG_OPEN_REPARSE_POINT);
    let file = itself.open(path).ok()?;
    let meta = file.metadata().ok()?;
    if is_link(&meta) {
        return None;
    }
    if meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT == 0 && !in_cloud(&meta) {
        return Some(file);
    }
    // A file of OneDrive. This way of opening does not promise its content, so open it like any other
    // program does. Meanwhile, hold the file that was checked: nobody can put another one in its place.
    drop(file);
    let held = itself
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
        .open(path)
        .ok()?;
    if is_link(&held.metadata().ok()?) {
        return None;
    }
    File::open(path).ok()
}

#[cfg(not(any(windows, target_os = "linux", target_os = "macos")))]
pub(crate) fn open(path: &Path) -> Option<File> {
    File::open(path).ok()
}

/// Real links and harmless marks for the tests on Windows. Neither needs special rights.
#[cfg(all(test, windows))]
pub(crate) mod testing {
    use std::{
        fs::File, os::windows::fs::OpenOptionsExt, os::windows::io::AsRawHandle, path::Path,
    };
    use windows_sys::Win32::{
        Storage::FileSystem::{FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT},
        System::{Ioctl::FSCTL_SET_REPARSE_POINT, IO::DeviceIoControl},
    };

    pub(crate) fn junction(link: &Path, target: &Path) {
        // mklink does not take the long form of a path.
        let plain = |p: &Path| p.to_str().unwrap().trim_start_matches(r"\\?\").to_owned();
        let out = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J", &plain(link), &plain(target)])
            .output()
            .unwrap();
        assert!(out.status.success(), "{out:?}");
    }

    /// Marks an empty folder or a file like a cloud service does: a reparse point that is no link.
    /// No driver knows this tag, so the content is out of reach, as with OneDrive turned off.
    pub(crate) fn mark(path: &Path) {
        let mut data = Vec::new();
        data.extend(0x4242u32.to_le_bytes());
        data.extend(4u16.to_le_bytes()); // length of what follows the GUID
        data.extend(0u16.to_le_bytes());
        data.extend(*b"front office tst"); // the GUID that a tag of our own needs
        data.extend([1, 2, 3, 4]);
        let file = File::options()
            .write(true)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
            .open(path)
            .unwrap();
        let mut returned = 0;
        // SAFETY: the handle and the buffers live until the call returns, and the lengths are theirs.
        let done = unsafe {
            DeviceIoControl(
                file.as_raw_handle(),
                FSCTL_SET_REPARSE_POINT,
                data.as_ptr().cast(),
                data.len() as u32,
                std::ptr::null_mut(),
                0,
                &mut returned,
                std::ptr::null_mut(),
            )
        };
        assert_ne!(done, 0, "{}", std::io::Error::last_os_error());
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use crate::season_reports::{read_file, safe_path};

    #[test]
    fn refuses_junctions_and_what_is_behind_them() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().canonicalize().unwrap();
        let (real, link) = (root.join("real"), root.join("link"));
        fs::create_dir_all(real.join("inside")).unwrap();
        fs::write(real.join("inside/file.json"), "{}").unwrap();
        testing::junction(&link, &real);
        assert!(
            link.join("inside/file.json").is_file(),
            "the junction works"
        );

        assert!(is_link(&fs::symlink_metadata(&link).unwrap()));
        assert!(safe_path(&real.join("inside"), true));
        assert!(!safe_path(&link, true));
        assert!(!safe_path(&link.join("inside"), true));
        assert!(!safe_path(&link.join("inside/file.json"), false));
        assert_eq!(
            read_file(&real.join("inside/file.json"), "no").unwrap(),
            b"{}"
        );
        assert_eq!(
            read_file(&link.join("inside/file.json"), "no").unwrap_err(),
            "no"
        );
        assert!(open(&link).is_none());
    }

    #[test]
    fn a_reparse_point_that_leads_nowhere_is_no_link() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().canonicalize().unwrap();
        let (folder, file) = (root.join("folder"), root.join("file.json"));
        fs::create_dir(&folder).unwrap();
        fs::write(&file, "{}").unwrap();
        testing::mark(&folder);
        testing::mark(&file);
        for path in [&folder, &file] {
            use std::os::windows::fs::MetadataExt;
            let meta = fs::symlink_metadata(path).unwrap();
            assert_ne!(meta.file_attributes() & 0x400, 0, "the mark is there");
            assert!(!is_link(&meta));
        }
        assert!(safe_path(&folder, true));
        assert!(safe_path(&file, false));
        // Nobody can give the content. That is an error, and never an empty or wrong file.
        assert_eq!(read_file(&file, "no").unwrap_err(), "no");
    }
}
