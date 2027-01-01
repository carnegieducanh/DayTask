//! Sao lưu atomic.db: mỗi ngày một bản vào "<thư mục người dùng>\Atomic Backup", và khôi
//! phục từ một bản. Thư mục nằm ngoài %APPDATA%\com.atomic.app vì gỡ app có thể xoá cả chỗ đó.
//!
//! Khôi phục không thay file khi app đang chạy: Windows khoá file đang mở, và WAL cũ có thể
//! bị áp lên file mới. Chỉ đặt sẵn bản cần dùng cạnh atomic.db rồi khởi động lại; lần mở sau
//! plugin ở `init` mới đổi file, trước khi plugin SQL mở DB.

use std::{
    fs, io,
    path::{Path, PathBuf},
    time::{Duration, Instant, UNIX_EPOCH},
};

use serde::Serialize;
use sqlx::{
    sqlite::{SqliteConnectOptions, SqliteConnection, SqliteJournalMode},
    ConnectOptions, Connection,
};
use tauri::{
    plugin::{self, TauriPlugin},
    AppHandle, Manager, Runtime, State,
};

const DB_FILE: &str = "atomic.db";
/// Bản chờ thay vào atomic.db ở lần mở app kế tiếp.
const STAGED_FILE: &str = "atomic.db.restore";
/// File cũ trong lúc đang đổi, xoá khi đổi xong.
const OLD_FILE: &str = "atomic.db.old";
const DIR_NAME: &str = "Atomic Backup";

const KEEP_DAYS: usize = 7;
const KEEP_SAFETY: usize = 3;

const DAILY_PREFIX: &str = "atomic-";
/// Bản chụp dữ liệu hiện tại ngay trước khi khôi phục, để quay lại được.
const SAFETY_PREFIX: &str = "atomic-before-restore-";

// Mã lỗi frontend dịch ra câu cho người dùng (t.settings.backupErrors); lỗi khác gửi nguyên văn.
const ERR_DAMAGED: &str = "damaged";
const ERR_NEWER: &str = "newer";
const ERR_MISSING: &str = "missing";

#[derive(Serialize, Clone, Copy, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Daily,
    Safety,
}

#[derive(Serialize, Clone, Debug)]
pub struct BackupFile {
    name: String,
    kind: Kind,
    /// Epoch mili giây.
    saved_at: u64,
    size: u64,
}

#[derive(Serialize)]
pub struct BackupList {
    dir: String,
    /// Mới nhất trước.
    files: Vec<BackupFile>,
}

#[derive(Serialize, Clone)]
pub struct RestoreOutcome {
    /// None = đã khôi phục xong.
    error: Option<String>,
}

pub struct BackupState {
    /// Sao lưu tự động và nút "Sao lưu ngay" không được ghi chồng nhau.
    lock: tokio::sync::Mutex<()>,
    latest_migration: i64,
    outcome: std::sync::Mutex<Option<RestoreOutcome>>,
}

fn text(e: impl std::fmt::Display) -> String {
    e.to_string()
}

// ── Tên file ──

fn matches_pattern(s: &str, pattern: &str) -> bool {
    s.len() == pattern.len()
        && s.bytes().zip(pattern.bytes()).all(|(c, p)| if p == b'0' { c.is_ascii_digit() } else { c == p })
}

fn is_date(s: &str) -> bool {
    matches_pattern(s, "0000-00-00")
}

fn is_stamp(s: &str) -> bool {
    matches_pattern(s, "0000-00-00-000000")
}

/// File không đúng tên do app đặt thì bỏ qua: không liệt kê, không bao giờ xoá.
fn kind_of(name: &str) -> Option<Kind> {
    let stem = name.strip_suffix(".db")?;
    if stem.strip_prefix(SAFETY_PREFIX).is_some_and(is_stamp) {
        return Some(Kind::Safety);
    }
    stem.strip_prefix(DAILY_PREFIX).is_some_and(is_date).then_some(Kind::Daily)
}

fn list(dir: &Path) -> Result<Vec<BackupFile>, String> {
    if !dir.exists() {
        return Ok(vec![]);
    }
    let mut files = vec![];
    for item in fs::read_dir(dir).map_err(text)? {
        let item = item.map_err(text)?;
        let name = item.file_name().to_string_lossy().into_owned();
        let Some(kind) = kind_of(&name) else { continue };
        let meta = item.metadata().map_err(text)?;
        let saved_at = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map_or(0, |d| d.as_millis() as u64);
        files.push(BackupFile { name, kind, saved_at, size: meta.len() });
    }
    files.sort_by(|a, b| b.saved_at.cmp(&a.saved_at).then_with(|| b.name.cmp(&a.name)));
    Ok(files)
}

/// Các bản được xoá: giữ KEEP_DAYS ngày gần nhất + bản cuối của mỗi tháng, và KEEP_SAFETY bản
/// "trước khi khôi phục" gần nhất. Xếp theo ngày trong tên, không theo giờ sửa file.
fn expired(names: &[&str]) -> Vec<String> {
    let sorted = |kind: Kind| {
        let mut v: Vec<&str> = names.iter().copied().filter(|n| kind_of(n) == Some(kind)).collect();
        v.sort_unstable_by(|a, b| b.cmp(a));
        v
    };
    let month = |name: &str| name[DAILY_PREFIX.len()..DAILY_PREFIX.len() + 7].to_string();
    let daily = sorted(Kind::Daily);
    let old_daily = daily
        .iter()
        .enumerate()
        .skip(KEEP_DAYS)
        // Danh sách giảm dần: bản liền trước cùng tháng nghĩa là tháng đó còn bản mới hơn
        .filter(|(i, name)| month(daily[i - 1]) == month(name))
        .map(|(_, name)| name.to_string());
    let old_safety = sorted(Kind::Safety).into_iter().skip(KEEP_SAFETY).map(str::to_string);
    old_daily.chain(old_safety).collect()
}

fn prune(dir: &Path) -> Result<(), String> {
    let files = list(dir)?;
    let names: Vec<&str> = files.iter().map(|f| f.name.as_str()).collect();
    for name in expired(&names) {
        // Không xoá được (đang mở ở chương trình khác) thì để lần sau
        let _ = fs::remove_file(dir.join(name));
    }
    Ok(())
}

// ── Chụp và kiểm tra ──

fn remove_if_exists(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}

async fn open_read_only(path: &Path) -> Result<SqliteConnection, sqlx::Error> {
    SqliteConnectOptions::new().filename(path).create_if_missing(false).read_only(true).connect().await
}

/// File mở được, không hỏng và đúng là DB của app → trả về số migration của nó.
async fn check(path: &Path) -> Result<i64, String> {
    async fn read(path: &Path) -> Result<(String, i64), sqlx::Error> {
        let mut conn = open_read_only(path).await?;
        let health: String = sqlx::query_scalar("PRAGMA quick_check").fetch_one(&mut conn).await?;
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM tasks").fetch_one(&mut conn).await?;
        let version = sqlx::query_scalar("SELECT MAX(version) FROM _sqlx_migrations").fetch_one(&mut conn).await?;
        conn.close().await?;
        Ok((health, version))
    }
    match read(path).await {
        Ok((health, version)) if health == "ok" => Ok(version),
        _ => Err(ERR_DAMAGED.into()),
    }
}

/// Chụp DB đang dùng ra `dest`. VACUUM INTO lấy trọn dữ liệu đã ghi kể cả phần còn trong WAL.
/// Ghi ra file tạm, kiểm tra xong mới đổi tên → không bao giờ thay bản tốt bằng bản dở.
async fn snapshot(db: &Path, dest: &Path) -> Result<(), String> {
    async fn write(db: &Path, tmp: &Path) -> Result<(), String> {
        let mut conn = open_read_only(db).await.map_err(text)?;
        let done = sqlx::query("VACUUM INTO ?1").bind(tmp.to_string_lossy().into_owned()).execute(&mut conn).await;
        conn.close().await.map_err(text)?;
        done.map_err(text)?;
        check(tmp).await?;
        fs::File::options().write(true).open(tmp).and_then(|f| f.sync_all()).map_err(text)
    }
    let tmp = dest.with_extension("tmp");
    remove_if_exists(&tmp).map_err(text)?;
    let result = match write(db, &tmp).await {
        Ok(()) => fs::rename(&tmp, dest).map_err(text),
        Err(e) => Err(e),
    };
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result
}

async fn backup(db: &Path, dir: &Path, date: &str, force: bool) -> Result<(), String> {
    if !is_date(date) {
        return Err(format!("invalid date: {date}"));
    }
    let dest = dir.join(format!("{DAILY_PREFIX}{date}.db"));
    if dest.exists() && !force {
        return Ok(());
    }
    fs::create_dir_all(dir).map_err(text)?;
    snapshot(db, &dest).await?;
    prune(dir)
}

// ── Khôi phục ──

/// Cất dữ liệu hiện tại thành một bản riêng rồi đặt bản được chọn cạnh atomic.db, chờ khởi động lại.
async fn stage(db: &Path, dir: &Path, name: &str, stamp: &str, latest_migration: i64) -> Result<(), String> {
    if !is_stamp(stamp) {
        return Err(format!("invalid stamp: {stamp}"));
    }
    let source = dir.join(name);
    if kind_of(name).is_none() || !source.exists() {
        return Err(ERR_MISSING.into());
    }
    // DB của bản app mới hơn: plugin SQL sẽ từ chối mở vì gặp migration lạ
    if check(&source).await? > latest_migration {
        return Err(ERR_NEWER.into());
    }

    let tmp = db.with_file_name(format!("{STAGED_FILE}.tmp"));
    remove_if_exists(&tmp).map_err(text)?;
    fs::copy(&source, &tmp).map_err(text)?;
    // VACUUM INTO không giữ chế độ WAL; thiếu nó thì hai cửa sổ cùng đọc ghi dễ bị "database is locked"
    let conn = SqliteConnectOptions::new()
        .filename(&tmp)
        .create_if_missing(false)
        .journal_mode(SqliteJournalMode::Wal)
        .connect()
        .await
        .map_err(text)?;
    conn.close().await.map_err(text)?;

    snapshot(db, &dir.join(format!("{SAFETY_PREFIX}{stamp}.db"))).await?;
    prune(dir)?;
    fs::rename(&tmp, db.with_file_name(STAGED_FILE)).map_err(text)
}

/// Tiến trình cũ có thể chưa nhả file ngay sau khi khởi động lại → thử lại tới `deadline`.
fn rename_until(from: &Path, to: &Path, deadline: Instant) -> io::Result<()> {
    loop {
        match fs::rename(from, to) {
            Err(_) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(100)),
            result => return result,
        }
    }
}

/// Thay atomic.db bằng bản đang chờ. None = không có gì chờ. Lỗi giữa chừng thì trả file cũ về chỗ.
fn swap_staged(app_dir: &Path, wait: Duration) -> Option<Result<(), String>> {
    let staged = app_dir.join(STAGED_FILE);
    if !staged.exists() {
        return None;
    }
    let db = app_dir.join(DB_FILE);
    let deadline = Instant::now() + wait;
    let mut moved: Vec<(PathBuf, PathBuf)> = vec![];
    let mut swap = || -> io::Result<()> {
        // WAL đi cùng file cũ: để lại thì SQLite áp nó lên file mới
        for suffix in ["", "-wal", "-shm"] {
            let from = app_dir.join(format!("{DB_FILE}{suffix}"));
            let to = app_dir.join(format!("{OLD_FILE}{suffix}"));
            if from.exists() {
                rename_until(&from, &to, deadline)?;
                moved.push((from, to));
            }
        }
        rename_until(&staged, &db, deadline)
    };
    match swap() {
        Ok(()) => {
            for suffix in ["", "-wal", "-shm"] {
                let _ = fs::remove_file(app_dir.join(format!("{OLD_FILE}{suffix}")));
            }
            Some(Ok(()))
        }
        Err(e) => {
            for (from, to) in moved.iter().rev() {
                let _ = fs::rename(to, from);
            }
            // Bỏ bản chờ để nó không bất ngờ được áp ở một lần mở app sau này
            if db.exists() {
                let _ = fs::remove_file(&staged);
            }
            Some(Err(e.to_string()))
        }
    }
}

// ── Tauri ──

/// Phải đăng ký sau single-instance (chỉ còn một tiến trình) — plugin chạy trước khi cửa sổ được
/// tạo nên DB chưa ai mở.
pub fn init<R: Runtime>(latest_migration: i64) -> TauriPlugin<R> {
    plugin::Builder::new("backup")
        .setup(move |app, _| {
            let outcome = swap_staged(&app.path().app_config_dir()?, Duration::from_secs(10));
            app.manage(BackupState {
                lock: tokio::sync::Mutex::new(()),
                latest_migration,
                outcome: std::sync::Mutex::new(outcome.map(|r| RestoreOutcome { error: r.err() })),
            });
            Ok(())
        })
        .build()
}

fn paths(app: &AppHandle) -> Result<(PathBuf, PathBuf), String> {
    let db = app.path().app_config_dir().map_err(text)?.join(DB_FILE);
    let dir = app.path().home_dir().map_err(text)?.join(DIR_NAME);
    Ok((db, dir))
}

fn list_response(dir: &Path) -> Result<BackupList, String> {
    Ok(BackupList { dir: dir.to_string_lossy().into_owned(), files: list(dir)? })
}

#[tauri::command]
pub async fn backup_list(app: AppHandle) -> Result<BackupList, String> {
    list_response(&paths(&app)?.1)
}

/// Sao lưu ngày `date`; đã có bản của ngày đó thì bỏ qua, trừ khi `force`.
#[tauri::command]
pub async fn backup_now(app: AppHandle, state: State<'_, BackupState>, date: String, force: bool) -> Result<BackupList, String> {
    let _guard = state.lock.lock().await;
    let (db, dir) = paths(&app)?;
    backup(&db, &dir, &date, force).await?;
    list_response(&dir)
}

/// Chuẩn bị bản `name` rồi khởi động lại app để dùng nó.
#[tauri::command]
pub async fn backup_restore(app: AppHandle, state: State<'_, BackupState>, name: String, stamp: String) -> Result<(), String> {
    let _guard = state.lock.lock().await;
    let (db, dir) = paths(&app)?;
    stage(&db, &dir, &name, &stamp, state.latest_migration).await?;
    if tauri::is_dev() {
        // `tauri dev` tắt luôn Vite khi tiến trình nó theo dõi kết thúc, tự mở lại sẽ ra cửa sổ trắng
        app.exit(0);
    } else {
        app.request_restart();
    }
    Ok(())
}

/// Kết quả khôi phục của lần mở app này, chỉ trả về một lần.
#[tauri::command]
pub fn backup_restore_outcome(state: State<'_, BackupState>) -> Option<RestoreOutcome> {
    state.outcome.lock().ok()?.take()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("atomic-backup-test-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    async fn live_db(path: &Path, migration: i64) -> SqliteConnection {
        let mut conn = SqliteConnectOptions::new()
            .filename(path)
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal)
            .connect()
            .await
            .unwrap();
        sqlx::raw_sql("CREATE TABLE tasks (id INTEGER PRIMARY KEY, title TEXT); CREATE TABLE _sqlx_migrations (version BIGINT);")
            .execute(&mut conn)
            .await
            .unwrap();
        sqlx::query("INSERT INTO _sqlx_migrations VALUES (?1)").bind(migration).execute(&mut conn).await.unwrap();
        conn
    }

    async fn add(conn: &mut SqliteConnection, title: &str) {
        sqlx::query("INSERT INTO tasks (title) VALUES (?1)").bind(title).execute(conn).await.unwrap();
    }

    async fn titles(path: &Path) -> Vec<String> {
        let mut conn = open_read_only(path).await.unwrap();
        let rows = sqlx::query_scalar("SELECT title FROM tasks ORDER BY id").fetch_all(&mut conn).await.unwrap();
        conn.close().await.unwrap();
        rows
    }

    #[test]
    fn keeps_recent_days_and_last_of_each_month() {
        let mut names: Vec<String> = (1..=31).map(|d| format!("atomic-2026-12-{d:02}.db")).collect();
        names.extend((1..=9).map(|d| format!("atomic-2027-01-{d:02}.db")));
        names.extend(["atomic-2026-11-28.db", "atomic-2026-11-30.db", "ghi-chu.txt", "atomic-2026-xx-01.db"].map(String::from));
        names.extend((1..=5).map(|i| format!("atomic-before-restore-2027-01-0{i}-101112.db")));
        let refs: Vec<&str> = names.iter().map(String::as_str).collect();
        let gone = expired(&refs);
        let mut kept: Vec<&str> = refs.iter().copied().filter(|n| !gone.iter().any(|g| g == n)).collect();
        kept.sort_unstable();
        assert_eq!(
            kept,
            [
                "atomic-2026-11-30.db", "atomic-2026-12-31.db", "atomic-2026-xx-01.db",
                "atomic-2027-01-03.db", "atomic-2027-01-04.db", "atomic-2027-01-05.db", "atomic-2027-01-06.db",
                "atomic-2027-01-07.db", "atomic-2027-01-08.db", "atomic-2027-01-09.db",
                "atomic-before-restore-2027-01-03-101112.db", "atomic-before-restore-2027-01-04-101112.db",
                "atomic-before-restore-2027-01-05-101112.db", "ghi-chu.txt",
            ]
        );
    }

    #[tokio::test]
    async fn backs_up_while_open_and_restores() {
        let root = temp("roundtrip");
        let (db, dir) = (root.join(DB_FILE), root.join("backups"));
        let mut conn = live_db(&db, 35).await;
        add(&mut conn, "một").await;

        // Kết nối đang mở, dữ liệu còn trong WAL: bản sao vẫn phải đủ
        backup(&db, &dir, "2027-01-01", false).await.unwrap();
        let copy = dir.join("atomic-2027-01-01.db");
        assert_eq!(titles(&copy).await, ["một"]);

        add(&mut conn, "hai").await;
        backup(&db, &dir, "2027-01-01", false).await.unwrap();
        assert_eq!(titles(&copy).await, ["một"], "đã có bản của ngày thì giữ nguyên");

        stage(&db, &dir, "atomic-2027-01-01.db", "2027-01-01-080000", 35).await.unwrap();
        assert_eq!(titles(&dir.join("atomic-before-restore-2027-01-01-080000.db")).await, ["một", "hai"]);

        // File còn bị giữ: báo lỗi, dữ liệu nguyên vẹn, không để lại bản chờ
        assert!(swap_staged(&root, Duration::from_millis(200)).unwrap().is_err());
        assert!(!root.join(STAGED_FILE).exists());
        assert_eq!(titles(&db).await, ["một", "hai"]);

        stage(&db, &dir, "atomic-2027-01-01.db", "2027-01-01-080100", 35).await.unwrap();
        conn.close().await.unwrap();
        // WAL mồ côi của file cũ không được áp lên file mới
        fs::write(root.join("atomic.db-wal"), b"rac").unwrap();
        swap_staged(&root, Duration::from_millis(200)).unwrap().unwrap();
        assert_eq!(titles(&db).await, ["một"]);
        assert_eq!(fs::read(&db).unwrap()[18], 2, "vẫn ở chế độ WAL");
        assert!(swap_staged(&root, Duration::ZERO).is_none());
        let left: Vec<_> = fs::read_dir(&root).unwrap().map(|f| f.unwrap().file_name()).collect();
        assert!(!left.iter().any(|f| f.to_string_lossy().contains("old")), "{left:?}");

        backup(&db, &dir, "2027-01-01", true).await.unwrap();
        fs::remove_dir_all(&root).unwrap();
    }

    #[tokio::test]
    async fn finishes_a_swap_cut_short() {
        let root = temp("cut");
        let mut conn = live_db(&root.join(STAGED_FILE), 35).await;
        add(&mut conn, "bản chờ").await;
        conn.close().await.unwrap();
        // Mất điện ngay sau khi atomic.db đã đổi tên thành .old
        fs::write(root.join(OLD_FILE), b"cu").unwrap();
        fs::write(root.join("atomic.db-wal"), b"cu").unwrap();
        swap_staged(&root, Duration::ZERO).unwrap().unwrap();
        assert_eq!(titles(&root.join(DB_FILE)).await, ["bản chờ"]);
        fs::remove_dir_all(&root).unwrap();
    }

    #[tokio::test]
    async fn refuses_bad_files() {
        let root = temp("bad");
        let (db, dir) = (root.join(DB_FILE), root.join("backups"));
        let mut conn = live_db(&db, 36).await;
        add(&mut conn, "một").await;
        backup(&db, &dir, "2027-01-01", false).await.unwrap();
        let try_restore = |name: &'static str| stage(&db, &dir, name, "2027-01-02-080000", 35);

        assert_eq!(try_restore("atomic-2027-01-01.db").await.unwrap_err(), ERR_NEWER);
        assert_eq!(try_restore("atomic-2026-01-01.db").await.unwrap_err(), ERR_MISSING);
        assert_eq!(try_restore("..\\atomic.db").await.unwrap_err(), ERR_MISSING);
        fs::write(dir.join("atomic-2026-12-31.db"), b"khong phai sqlite").unwrap();
        assert_eq!(try_restore("atomic-2026-12-31.db").await.unwrap_err(), ERR_DAMAGED);
        assert!(!root.join(STAGED_FILE).exists());

        // Nguồn hỏng: báo lỗi và giữ nguyên bản tốt của ngày đó
        let good = fs::read(dir.join("atomic-2027-01-01.db")).unwrap();
        fs::write(root.join("hong.db"), b"khong phai sqlite").unwrap();
        assert!(backup(&root.join("hong.db"), &dir, "2027-01-01", true).await.is_err());
        assert!(backup(&root.join("khong-co.db"), &dir, "2027-01-01", true).await.is_err());
        assert_eq!(fs::read(dir.join("atomic-2027-01-01.db")).unwrap(), good);
        assert!(!dir.join("atomic-2027-01-01.tmp").exists());

        conn.close().await.unwrap();
        fs::remove_dir_all(&root).unwrap();
    }
}
