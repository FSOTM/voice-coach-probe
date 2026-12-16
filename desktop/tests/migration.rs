use std::{env, path::PathBuf};
use voicelink_studio::Library;
#[test]
fn audit_private_copy() {
    let Some(root) = env::var_os("VOICELINK_MIGRATION_SOURCE") else {
        return;
    };
    let folder = tempfile::tempdir().unwrap();
    let source = PathBuf::from(root);
    let db = Library::open(folder.path().join("copy")).unwrap();
    let first = db.scan(Some(&source), true, "morning");
    let list = db.list().unwrap();
    println!(
        "Imported {} distinct files; {} rejected",
        list.len(),
        first["skipped"]
    );
    assert_eq!(first["skipped"], 0);
    for row in &list {
        assert!(!db.read(&row.id).unwrap().is_empty())
    }
    assert_eq!(
        db.scan(Some(&source), true, "morning")["fresh"],
        serde_json::json!([])
    );
    assert_eq!(list.len(), db.list().unwrap().len());
}
