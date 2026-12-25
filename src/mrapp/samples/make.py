"""Makes the databases beside this file from the migrations of the Modrinth App.

    python3 -I make.py MIGRATIONS

MIGRATIONS holds packages/app-lib/migrations of github.com/modrinth/code. Every name is invented.
`later` adds by hand what the migrations between those in STEPS leave behind and the next ones need.
"""
import gzip, json, pathlib, sqlite3, sys, tempfile

HERE = pathlib.Path(__file__).resolve().parent
STEPS = {
    "old": [],
    "mid": ["20260611120000_instances-content-foundation"],
    "new": ["20260611120000_instances-content-foundation", "20260619120000_finish-instance-profile-migration",
            "20260624121000_imported-modpack-link-metadata", "20260723120000_quarantined-instances",
            "20260724120000_instance-group-definitions", "20260910120000_shared-content-store",
            "20261027140000_hidden-instances"],
}

LATER = """
ALTER TABLE profiles ADD COLUMN protocol_version INTEGER NULL;
ALTER TABLE profiles ADD COLUMN launcher_feature_version TEXT NOT NULL DEFAULT 'none';
ALTER TABLE profiles ADD COLUMN preferred_update_channel TEXT NOT NULL DEFAULT 'release';
CREATE TABLE join_log (profile_path TEXT NOT NULL, host TEXT NOT NULL, port INTEGER NOT NULL, join_time INTEGER NOT NULL);
CREATE INDEX join_log_profile_path ON join_log(profile_path);
CREATE TABLE attached_world_data (profile_path TEXT NOT NULL, world_type TEXT NOT NULL, world_id TEXT NOT NULL,
    display_status TEXT NOT NULL DEFAULT 'normal', project_id TEXT NULL, content_kind TEXT NULL);
CREATE INDEX attached_world_data_profile_path ON attached_world_data(profile_path);
CREATE TABLE install_jobs (id TEXT NOT NULL PRIMARY KEY, state JSONB NOT NULL);
CREATE TABLE app_metadata (key TEXT NOT NULL PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);
"""

# path, stage, name, game, loader, its version, groups, everything else
ROWS = [
    ("Old Mill", "installed", "Old Mill", "1.20.1", "fabric", "0.15.0", ["Farm", "Zoo"], dict(
        linked_project_id="AAAAAAAA", linked_version_id="BBBBBBBB", last_played=1700000000,
        submitted_time_played=60, recent_time_played=30, override_java_path="/opt/java 17/bin/java",
        override_extra_launch_args=["-Dname=Old Mill", "-Dodd=a\"b\\c'd", "-Dplain=\u00fc"],
        override_custom_env_vars=[["MILL", "wheel \"1\""], ["LONG", "x" * 300]], override_mc_memory_max=4096,
        override_mc_force_fullscreen=0, override_mc_game_resolution_x=1280, override_mc_game_resolution_y=720,
        override_hook_pre_launch="echo pre", override_hook_wrapper="gamemoderun", override_hook_post_exit="echo post")),
    ("barn", "not_installed", "Barn", "1.21", "vanilla", None, [], {}),
    ("smithy", "installed", "\u00fc" * 70, "1.20.1", "forge", "1.20.1-47.2.0", ["Farm"], {}),
    ("loose", "installed", "Loose", "1.20.1", "quilt", None, [], {}),
    ("half", "pack_installing", "Half", "1.20.1", "neoforge", "20.4.1", [], {}),
    ("odd", "installed", "Odd", "1.12.2", "rift", "1", [], {}),
    ("../barn", "installed", "Climber", "1.20.1", "vanilla", None, [], {}),
    ("away", "installed", "Away", "1.20.1", "vanilla", None, [], {}),
    ("gone", "installed", "Gone", "1.20.1", "vanilla", None, [], {}),
]


def fill(db):
    db.execute("INSERT INTO minecraft_users VALUES ('u', 1, 'Invented', 'canary-access', 'canary-refresh', 1)")
    db.execute("INSERT INTO modrinth_users VALUES ('m', 1, 'canary-session', 1)")
    for path, stage, name, game, loader, build, groups, more in ROWS:
        row = dict(path=path, install_stage=stage, name=name, game_version=game, mod_loader=loader,
                   mod_loader_version=build, groups=groups, created=1, modified=1,
                   override_extra_launch_args=[], override_custom_env_vars=[]) | more
        slots = ", ".join("jsonb(?)" if isinstance(v, list) else "?" for v in row.values())
        values = [json.dumps(v, ensure_ascii=False) if isinstance(v, list) else v for v in row.values()]
        db.execute(f"INSERT INTO profiles ({', '.join(row)}) VALUES ({slots})", values)


def pack(name, path):
    (HERE / f"{name}.gz").write_bytes(gzip.compress(path.read_bytes(), 9, mtime=0))


def make(kind, steps, migrations, tmp):
    path = tmp / f"{kind}.db"
    db = sqlite3.connect(path, isolation_level=None)
    # The App opens it like this; one page is on disk before anything reaches the log.
    db.execute("PRAGMA journal_mode = WAL")
    db.execute("PRAGMA wal_autocheckpoint = 0")
    db.executescript("BEGIN;" + (migrations / "20240711194701_init.sql").read_text() + "COMMIT;")
    fill(db)
    db.executescript(LATER)
    for step in steps:
        db.executescript("BEGIN;" + (migrations / f"{step}.sql").read_text() + "COMMIT;")
    if kind == "new":
        db.execute("INSERT INTO instance_quarantines SELECT id FROM instances WHERE path = 'odd'")
        db.execute("INSERT INTO instance_group_memberships SELECT id, 'group:favorites' FROM instances WHERE path = 'Old Mill'")
    pack(f"{kind}.db", path)
    pack(f"{kind}.db-wal", tmp / f"{kind}.db-wal")
    db.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    db.close()
    pack(f"{kind}-closed.db", path)


with tempfile.TemporaryDirectory(dir=HERE) as tmp:
    for kind, steps in STEPS.items():
        make(kind, steps, pathlib.Path(sys.argv[1]), pathlib.Path(tmp))
