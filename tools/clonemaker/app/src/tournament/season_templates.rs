use super::*;
pub(crate) fn export_stock_templates(
    base: &Path,
    output: &Path,
    character: usize,
) -> Result<(), String> {
    let source = mssb_clone_core::constants::CHAR_NAMES
        .get(character)
        .ok_or("Choose a character.")?;
    if hash(&mut File::open(base).map_err(message)?)? != BASE_SHA256 {
        return Err("Use a clean USA disc image (GYQE01 revision 0).".into());
    }
    let disc = Disc::iso(base).map_err(message)?;
    let dol = Dol::new(disc.system("main.dol").map_err(message)?).map_err(message)?;
    let body = mssb_clone_core::stock_pack::body(&disc, &dol, character).map_err(message)?;
    let parent = output
        .parent()
        .ok_or("Choose a folder for the templates.")?;
    let stage = tempfile::tempdir_in(parent).map_err(message)?;
    custom_textures::export(&body, source, stage.path()).map_err(message)?;
    publish(stage.path(), output)
}
