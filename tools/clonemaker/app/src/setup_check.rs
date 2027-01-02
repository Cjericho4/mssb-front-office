//! Stand-in until the setup check is merged. That version replaces this file: it asks for Rio's user folder,
//! checks it and remembers it.
use std::path::PathBuf;
use tauri::AppHandle;

pub(crate) fn remembered_rio_folder(_app: &AppHandle) -> Result<Option<PathBuf>, String> {
    Ok(None)
}
