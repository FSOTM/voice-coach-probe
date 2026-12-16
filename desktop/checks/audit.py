"""Read-only comparison of the selected legacy libraries and a desktop collection."""
import argparse
import hashlib
import json
from pathlib import Path
import sqlite3


def checksum(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def sources(root):
    suffixes={".wav",".ogg",".webm",".m4a",".mp3",".flac"}
    for path in root.iterdir():
        if path.suffix.lower() in suffixes and path.is_file(): yield path
    yield from (root/"mobile_probe/captures").glob("*.wav")
    for file in (root/"data/sessions").glob("*/*/manifest.json"):
        if not file.parent.name.startswith("smoke_"):
            yield from (p for p in file.parent.iterdir() if p.suffix.lower() in suffixes)
    for info in (root/"data/voice_coach").glob("*/info.json"):
        yield from (p for p in info.parent.glob("audio.*") if p.suffix.lower() in suffixes)


def audit(project, folder):
    expected={checksum(f) for f in sources(project)}
    db=sqlite3.connect((folder/"studio.sqlite3").resolve().as_uri()+"?mode=ro",uri=True)
    try:
        assert db.execute("pragma integrity_check").fetchone()==("ok",)
        entries=db.execute("select id,meta from recordings").fetchall()
        imported=set()
        for digest,text in entries:
            entry=json.loads(text)
            assert entry["id"]==digest
            assert checksum(folder/"audio"/(digest+"."+entry["suffix"]))==digest
            imported.add(digest)
        print(f"Source hashes: {len(expected)}, library: {len(imported)}, missing: {len(expected-imported)}")
        assert expected<=imported
        assert len(imported)==len(entries)
        print("SQLite integrity and SHA-256 comparison passed")
    finally:
        db.close()


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("project",type=Path)
    parser.add_argument("folder",type=Path)
    arguments=parser.parse_args()
    audit(arguments.project,arguments.folder)
