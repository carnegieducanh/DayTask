mod backup;
mod tray;
#[cfg(windows)]
mod win_icon;

use tauri::Manager;
use tauri_plugin_sql::{Migration, MigrationKind};
use tauri_plugin_window_state::{StateFlags, WindowExt};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let migrations = vec![
        Migration {
            version: 1,
            description: "create_tasks_table",
            sql: "CREATE TABLE IF NOT EXISTS tasks (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                title       TEXT NOT NULL,
                description TEXT,
                category    TEXT CHECK(category IN ('work','personal','health','learn')),
                priority    TEXT CHECK(priority IN ('high','mid','low')) DEFAULT 'mid',
                reminder    TEXT,
                date        TEXT NOT NULL,
                is_done     INTEGER DEFAULT 0,
                created_at  TEXT DEFAULT (datetime('now'))
            );",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "create_goals_table",
            sql: "CREATE TABLE IF NOT EXISTS goals (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                title       TEXT NOT NULL,
                description TEXT,
                category    TEXT CHECK(category IN ('work','personal','health','learn')),
                priority    TEXT CHECK(priority IN ('high','mid','low')) DEFAULT 'mid',
                year        INTEGER NOT NULL,
                quarter     TEXT CHECK(quarter IN ('Q1','Q2','Q3','Q4','full')),
                status      TEXT CHECK(status IN ('todo','doing','review','done')) DEFAULT 'todo',
                progress    INTEGER DEFAULT 0 CHECK(progress BETWEEN 0 AND 100),
                position    INTEGER DEFAULT 0,
                created_at  TEXT DEFAULT (datetime('now'))
            );",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "create_goal_checklist_items",
            sql: "CREATE TABLE IF NOT EXISTS goal_checklist_items (
                id       INTEGER PRIMARY KEY AUTOINCREMENT,
                goal_id  INTEGER NOT NULL,
                text     TEXT NOT NULL,
                is_done  INTEGER NOT NULL DEFAULT 0,
                position INTEGER NOT NULL DEFAULT 0
            );",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 4,
            description: "create_category_colors",
            sql: "CREATE TABLE IF NOT EXISTS category_colors (
                category TEXT PRIMARY KEY,
                color    TEXT NOT NULL
            );
            INSERT OR IGNORE INTO category_colors (category, color) VALUES
                ('work',     '#7DD3FC'),
                ('personal', '#86EFAC'),
                ('health',   '#FDBA74'),
                ('learn',    '#C4B5FD');",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 5,
            description: "add_repeat_daily_to_tasks",
            sql: "ALTER TABLE tasks ADD COLUMN repeat_daily INTEGER NOT NULL DEFAULT 0;",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 6,
            description: "create_task_time_entries",
            sql: "CREATE TABLE IF NOT EXISTS task_time_entries (
                task_id    INTEGER NOT NULL,
                date       TEXT NOT NULL,
                start_time TEXT NOT NULL,
                end_time   TEXT NOT NULL,
                PRIMARY KEY (task_id, date)
            );",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 7,
            description: "create_tags_and_task_tags",
            sql: "CREATE TABLE IF NOT EXISTS tags (
                id         INTEGER PRIMARY KEY AUTOINCREMENT,
                name       TEXT NOT NULL,
                color      TEXT NOT NULL,
                created_at TEXT DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS task_tags (
                task_id INTEGER NOT NULL,
                tag_id  INTEGER NOT NULL,
                PRIMARY KEY (task_id, tag_id)
            );",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 8,
            description: "expand_category_check_constraint",
            sql: "PRAGMA foreign_keys = OFF;
            ALTER TABLE tasks RENAME TO tasks_old;
            CREATE TABLE tasks (
                id           INTEGER PRIMARY KEY AUTOINCREMENT,
                title        TEXT NOT NULL,
                description  TEXT,
                category     TEXT CHECK(category IN ('work','personal','health','learn','creative','mindfulness','finance')),
                priority     TEXT CHECK(priority IN ('high','mid','low')) DEFAULT 'mid',
                reminder     TEXT,
                date         TEXT NOT NULL,
                is_done      INTEGER DEFAULT 0,
                created_at   TEXT DEFAULT (datetime('now')),
                repeat_daily INTEGER NOT NULL DEFAULT 0
            );
            INSERT INTO tasks SELECT * FROM tasks_old;
            DROP TABLE tasks_old;
            ALTER TABLE goals RENAME TO goals_old;
            CREATE TABLE goals (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                title       TEXT NOT NULL,
                description TEXT,
                category    TEXT CHECK(category IN ('work','personal','health','learn','creative','mindfulness','finance')),
                priority    TEXT CHECK(priority IN ('high','mid','low')) DEFAULT 'mid',
                year        INTEGER NOT NULL,
                quarter     TEXT CHECK(quarter IN ('Q1','Q2','Q3','Q4','full')),
                status      TEXT CHECK(status IN ('todo','doing','review','done')) DEFAULT 'todo',
                progress    INTEGER DEFAULT 0 CHECK(progress BETWEEN 0 AND 100),
                position    INTEGER DEFAULT 0,
                created_at  TEXT DEFAULT (datetime('now'))
            );
            INSERT INTO goals SELECT * FROM goals_old;
            DROP TABLE goals_old;
            PRAGMA foreign_keys = ON;
            INSERT OR IGNORE INTO category_colors (category, color) VALUES
                ('creative',    '#F9A8D4'),
                ('mindfulness', '#6EE7B7'),
                ('finance',     '#FDE68A');",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 9,
            description: "add_series_fields_to_tasks",
            sql: "ALTER TABLE tasks ADD COLUMN series_id INTEGER DEFAULT NULL;
            ALTER TABLE tasks ADD COLUMN repeat_end_date TEXT DEFAULT NULL;
            UPDATE tasks SET repeat_daily = 0
            WHERE repeat_daily = 1 AND is_done = 0
              AND id != (
                SELECT t2.id FROM tasks t2
                WHERE t2.repeat_daily = 1 AND t2.is_done = 0
                  AND t2.title = tasks.title AND t2.category = tasks.category
                ORDER BY t2.date DESC, t2.id ASC
                LIMIT 1
              );",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 10,
            description: "create_journal_entries",
            sql: "CREATE TABLE IF NOT EXISTS journal_entries (
                id         INTEGER PRIMARY KEY AUTOINCREMENT,
                date       TEXT NOT NULL,
                type       TEXT NOT NULL CHECK(type IN ('gratitude','lesson')),
                items      TEXT NOT NULL DEFAULT '[]',
                created_at TEXT DEFAULT (datetime('now')),
                updated_at TEXT DEFAULT (datetime('now'))
            );
            CREATE INDEX IF NOT EXISTS idx_journal_date ON journal_entries(date, type);",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 11,
            description: "add_color_to_tasks",
            sql: "ALTER TABLE tasks ADD COLUMN color TEXT DEFAULT NULL;",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 12,
            description: "create_weekly_checklist",
            sql: "CREATE TABLE IF NOT EXISTS weekly_checklist (
                id         INTEGER PRIMARY KEY AUTOINCREMENT,
                week_key   TEXT NOT NULL,
                text       TEXT NOT NULL,
                is_done    INTEGER NOT NULL DEFAULT 0,
                position   INTEGER NOT NULL DEFAULT 0,
                created_at TEXT DEFAULT (datetime('now'))
            );
            CREATE INDEX IF NOT EXISTS idx_weekly_checklist_week ON weekly_checklist(week_key);",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 13,
            description: "create_vocab_words",
            sql: "CREATE TABLE IF NOT EXISTS vocab_words (
                id         INTEGER PRIMARY KEY AUTOINCREMENT,
                word       TEXT NOT NULL,
                ipa        TEXT NOT NULL DEFAULT '',
                meaning    TEXT NOT NULL,
                position   INTEGER NOT NULL DEFAULT 0,
                created_at TEXT DEFAULT (datetime('now'))
            );",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 14,
            description: "vocab_words_add_pos_meaning_en",
            sql: "ALTER TABLE vocab_words ADD COLUMN part_of_speech TEXT NOT NULL DEFAULT '';
                  ALTER TABLE vocab_words ADD COLUMN meaning_en TEXT NOT NULL DEFAULT '';",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 15,
            description: "create_quotes_tables",
            sql: "CREATE TABLE IF NOT EXISTS quotes (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                text        TEXT NOT NULL,
                author      TEXT DEFAULT NULL,
                language    TEXT NOT NULL DEFAULT 'EN',
                is_favorite INTEGER NOT NULL DEFAULT 0,
                created_at  TEXT DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS quote_tags (
                quote_id INTEGER NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
                tag      TEXT NOT NULL,
                PRIMARY KEY (quote_id, tag)
            );
            PRAGMA foreign_keys = ON;",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 16,
            description: "add_other_category",
            sql: "PRAGMA foreign_keys = OFF;
            ALTER TABLE tasks RENAME TO tasks_old;
            CREATE TABLE tasks (
                id              INTEGER PRIMARY KEY AUTOINCREMENT,
                title           TEXT NOT NULL,
                description     TEXT,
                category        TEXT CHECK(category IN ('work','personal','health','learn','creative','mindfulness','finance','other')),
                priority        TEXT CHECK(priority IN ('high','mid','low')) DEFAULT 'mid',
                reminder        TEXT,
                date            TEXT NOT NULL,
                is_done         INTEGER DEFAULT 0,
                created_at      TEXT DEFAULT (datetime('now')),
                repeat_daily    INTEGER NOT NULL DEFAULT 0,
                series_id       INTEGER DEFAULT NULL,
                repeat_end_date TEXT DEFAULT NULL,
                color           TEXT DEFAULT NULL
            );
            INSERT INTO tasks SELECT * FROM tasks_old;
            DROP TABLE tasks_old;
            PRAGMA foreign_keys = ON;
            INSERT OR IGNORE INTO category_colors (category, color) VALUES ('other', '#9E9E9E');",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 17,
            description: "deduplicate_daily_instances_and_add_unique_index",
            sql: "DELETE FROM task_tags WHERE task_id IN (
                SELECT id FROM tasks WHERE series_id IS NOT NULL AND id NOT IN (
                    SELECT MIN(id) FROM tasks WHERE series_id IS NOT NULL GROUP BY series_id, date
                )
            );
            DELETE FROM task_time_entries WHERE task_id IN (
                SELECT id FROM tasks WHERE series_id IS NOT NULL AND id NOT IN (
                    SELECT MIN(id) FROM tasks WHERE series_id IS NOT NULL GROUP BY series_id, date
                )
            );
            DELETE FROM tasks WHERE series_id IS NOT NULL AND id NOT IN (
                SELECT MIN(id) FROM tasks WHERE series_id IS NOT NULL GROUP BY series_id, date
            );
            CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_series_date ON tasks (series_id, date);",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 18,
            description: "create_books_tables",
            sql: "CREATE TABLE IF NOT EXISTS books (
                id            INTEGER PRIMARY KEY AUTOINCREMENT,
                title         TEXT NOT NULL,
                author        TEXT DEFAULT NULL,
                cover_image   TEXT DEFAULT NULL,
                status        TEXT NOT NULL CHECK(status IN ('reading','finished','want_to_read')) DEFAULT 'finished',
                finished_date TEXT DEFAULT NULL,
                notes         TEXT DEFAULT NULL,
                created_at    TEXT DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS book_tags (
                book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
                tag     TEXT NOT NULL,
                PRIMARY KEY (book_id, tag)
            );
            CREATE TABLE IF NOT EXISTS book_reading_goals (
                year INTEGER PRIMARY KEY,
                goal INTEGER NOT NULL
            );
            PRAGMA foreign_keys = ON;",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 19,
            description: "create_book_tag_pool",
            sql: "CREATE TABLE IF NOT EXISTS book_tag_pool (
                tag TEXT PRIMARY KEY
            );
            INSERT OR IGNORE INTO book_tag_pool (tag) SELECT DISTINCT tag FROM book_tags;",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 20,
            description: "create_projects_tables",
            sql: "CREATE TABLE IF NOT EXISTS project_folders (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                name        TEXT NOT NULL UNIQUE,
                cover_image TEXT DEFAULT NULL,
                created_at  TEXT DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS projects (
                id             INTEGER PRIMARY KEY AUTOINCREMENT,
                title          TEXT NOT NULL,
                status         TEXT NOT NULL CHECK(status IN ('in_progress','completed')) DEFAULT 'in_progress',
                start_date     TEXT DEFAULT NULL,
                completed_date TEXT DEFAULT NULL,
                notes          TEXT DEFAULT NULL,
                link_repo      TEXT DEFAULT NULL,
                link_youtube   TEXT DEFAULT NULL,
                created_at     TEXT DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS project_folder_links (
                project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                folder_id  INTEGER NOT NULL REFERENCES project_folders(id) ON DELETE CASCADE,
                PRIMARY KEY (project_id, folder_id)
            );
            PRAGMA foreign_keys = ON;",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 21,
            description: "add_project_cover_image",
            sql: "ALTER TABLE projects ADD COLUMN cover_image TEXT DEFAULT NULL;",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 22,
            description: "add_project_category_and_composer",
            sql: "ALTER TABLE projects ADD COLUMN category TEXT NOT NULL DEFAULT 'product' CHECK(category IN ('product','figma','piano'));
                ALTER TABLE projects ADD COLUMN composer TEXT DEFAULT NULL;
                PRAGMA foreign_keys = OFF;
                CREATE TABLE project_folders_new (
                    id          INTEGER PRIMARY KEY AUTOINCREMENT,
                    name        TEXT NOT NULL,
                    category    TEXT NOT NULL CHECK(category IN ('product','figma','piano')) DEFAULT 'product',
                    cover_image TEXT DEFAULT NULL,
                    created_at  TEXT DEFAULT (datetime('now')),
                    UNIQUE(name, category)
                );
                INSERT INTO project_folders_new (id, name, category, cover_image, created_at)
                    SELECT id, name, 'product', cover_image, created_at FROM project_folders;
                DROP TABLE project_folders;
                ALTER TABLE project_folders_new RENAME TO project_folders;
                PRAGMA foreign_keys = ON;",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 23,
            description: "add_project_cover_position",
            sql: "ALTER TABLE projects ADD COLUMN cover_position TEXT DEFAULT NULL;",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 24,
            description: "add_project_folder_cover_position",
            sql: "ALTER TABLE project_folders ADD COLUMN cover_position TEXT DEFAULT NULL;",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 25,
            description: "add_project_cover_thumb",
            sql: "ALTER TABLE projects ADD COLUMN cover_image_thumb TEXT DEFAULT NULL;",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 26,
            description: "add_book_want_to_read_date",
            sql: "ALTER TABLE books ADD COLUMN want_to_read_date TEXT DEFAULT NULL;",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 27,
            description: "rename_book_want_to_read_date_to_started_date",
            sql: "ALTER TABLE books RENAME COLUMN want_to_read_date TO started_date;",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 28,
            description: "goal_quarter_to_quarters_multi_select",
            sql: "PRAGMA foreign_keys = OFF;
            ALTER TABLE goals RENAME TO goals_old;
            CREATE TABLE goals (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                title       TEXT NOT NULL,
                description TEXT,
                category    TEXT CHECK(category IN ('work','personal','health','learn','creative','mindfulness','finance')),
                priority    TEXT CHECK(priority IN ('high','mid','low')) DEFAULT 'mid',
                year        INTEGER NOT NULL,
                quarters    TEXT NOT NULL DEFAULT 'Q1',
                status      TEXT CHECK(status IN ('todo','doing','review','done')) DEFAULT 'todo',
                progress    INTEGER DEFAULT 0 CHECK(progress BETWEEN 0 AND 100),
                position    INTEGER DEFAULT 0,
                created_at  TEXT DEFAULT (datetime('now'))
            );
            INSERT INTO goals (id, title, description, category, priority, year, quarters, status, progress, position, created_at)
                SELECT id, title, description, category, priority, year, quarter, status, progress, position, created_at FROM goals_old;
            DROP TABLE goals_old;
            PRAGMA foreign_keys = ON;",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 29,
            description: "add_deck_position_to_tasks",
            sql: "ALTER TABLE tasks ADD COLUMN deck_position INTEGER DEFAULT NULL;",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 30,
            description: "create_vision_tables",
            sql: "CREATE TABLE IF NOT EXISTS visions (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                title       TEXT NOT NULL,
                target_date TEXT NOT NULL,
                start_date  TEXT NOT NULL,
                motto       TEXT DEFAULT NULL,
                reviewed_at TEXT DEFAULT NULL,
                created_at  TEXT DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS vision_aims (
                id            INTEGER PRIMARY KEY AUTOINCREMENT,
                vision_id     INTEGER NOT NULL REFERENCES visions(id) ON DELETE CASCADE,
                title         TEXT NOT NULL,
                category      TEXT NOT NULL DEFAULT 'learn',
                kind          TEXT NOT NULL CHECK(kind IN ('score','level','amount','checklist')),
                preset        TEXT DEFAULT NULL,
                scale_min     REAL DEFAULT NULL,
                scale_max     REAL DEFAULT NULL,
                target_value  REAL DEFAULT NULL,
                unit          TEXT DEFAULT NULL,
                items         TEXT NOT NULL DEFAULT '[]',
                status        TEXT NOT NULL DEFAULT 'in_progress' CHECK(status IN ('not_started','in_progress','achieved')),
                achieved_date TEXT DEFAULT NULL,
                next_step     TEXT DEFAULT NULL,
                next_date     TEXT DEFAULT NULL,
                position      INTEGER NOT NULL DEFAULT 0,
                created_at    TEXT DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS vision_aim_logs (
                id         INTEGER PRIMARY KEY AUTOINCREMENT,
                aim_id     INTEGER NOT NULL REFERENCES vision_aims(id) ON DELETE CASCADE,
                date       TEXT NOT NULL,
                value      REAL NOT NULL,
                note       TEXT DEFAULT NULL,
                created_at TEXT DEFAULT (datetime('now'))
            );
            CREATE INDEX IF NOT EXISTS idx_vision_aims_vision ON vision_aims(vision_id);
            CREATE INDEX IF NOT EXISTS idx_vision_aim_logs_aim ON vision_aim_logs(aim_id);",
            kind: MigrationKind::Up,
        },
        // Bỏ cột "Đang review" ở Kế hoạch năm: gộp vào "Đang thực hiện", xếp sau các
        // mục tiêu sẵn có (+1000; lần kéo thả đầu tiên sẽ đánh số lại 0..n).
        // CHECK của cột status vẫn còn 'review' — để nguyên, không cần dựng lại bảng.
        Migration {
            version: 31,
            description: "merge_goal_review_into_doing",
            sql: "UPDATE goals SET status = 'doing', position = position + 1000 WHERE status = 'review';",
            kind: MigrationKind::Up,
        },
        // Lịch lặp theo thứ + giờ trong tuần, chỉ ghi trên template (repeat_daily = 1,
        // series_id IS NULL). JSON [{"day":0-6,"start":"HH:MM"|null,"end":"HH:MM"|null}];
        // NULL = lặp mỗi ngày, không đặt giờ (hành vi cũ của "Lặp lại hàng ngày").
        Migration {
            version: 32,
            description: "add_repeat_days_to_tasks",
            sql: "ALTER TABLE tasks ADD COLUMN repeat_days TEXT DEFAULT NULL;",
            kind: MigrationKind::Up,
        },
        // Bảng màu đổi sang đúng 24 màu sự kiện của Google Calendar: màu cũ (bản dịu) → màu
        // mới cùng tên, ở cả màu danh mục lẫn màu riêng của task. Cùng bảng ghép với
        // LEGACY_COLOR_MAP trong src/utils/colorPalette.ts (dùng khi nhập backup cũ).
        Migration {
            version: 33,
            description: "google_calendar_event_colors",
            sql: "CREATE TEMP TABLE color_upgrade (old TEXT PRIMARY KEY, new TEXT NOT NULL);
            INSERT INTO color_upgrade (old, new) VALUES
                ('#C05476', '#AD1457'), ('#D85675', '#D81B60'), ('#D38179', '#E67C73'),
                ('#DA5234', '#D50000'), ('#E3683E', '#F4511E'), ('#DD7835', '#EF6C00'),
                ('#E0963C', '#F09300'), ('#E4B751', '#F6BF26'), ('#D8BE5E', '#E4C441'),
                ('#BCC256', '#C0CA33'), ('#82AA57', '#7CB342'), ('#489160', '#0B8043'),
                ('#54AD7F', '#33B679'), ('#429A8E', '#009688'), ('#4B99D2', '#039BE5'),
                ('#6489DF', '#4285F4'), ('#828BC2', '#7986CB'), ('#6E72C3', '#3F51B5'),
                ('#AE9CCE', '#B39DDB'), ('#A277AF', '#9E69AF'), ('#A75ABA', '#8E24AA'),
                ('#957367', '#795548'), ('#7C7C7C', '#616161'), ('#A3978B', '#A79B8E');
            UPDATE category_colors
               SET color = (SELECT new FROM color_upgrade WHERE old = UPPER(category_colors.color))
             WHERE UPPER(color) IN (SELECT old FROM color_upgrade);
            UPDATE tasks
               SET color = (SELECT new FROM color_upgrade WHERE old = UPPER(tasks.color))
             WHERE UPPER(color) IN (SELECT old FROM color_upgrade);
            DROP TABLE color_upgrade;",
            kind: MigrationKind::Up,
        },
        // Task gắn với một mục tiêu năm (goals.id). NULL = không thuộc mục tiêu nào.
        // Không khai FK: xoá mục tiêu thì code tự gỡ liên kết (confirmDeleteGoal).
        // Task lặp: template giữ goal_id, instance mới tạo chép theo template.
        Migration {
            version: 34,
            description: "add_goal_id_to_tasks",
            sql: "ALTER TABLE tasks ADD COLUMN goal_id INTEGER DEFAULT NULL;
            CREATE INDEX IF NOT EXISTS idx_tasks_goal ON tasks (goal_id);",
            kind: MigrationKind::Up,
        },
        // Mục checklist tuần bấm "Lên lịch" → task; tích task thì mục checklist tích theo
        Migration {
            version: 35,
            description: "add_task_id_to_weekly_checklist",
            sql: "ALTER TABLE weekly_checklist ADD COLUMN task_id INTEGER DEFAULT NULL;
            CREATE INDEX IF NOT EXISTS idx_weekly_checklist_task ON weekly_checklist (task_id);",
            kind: MigrationKind::Up,
        },
    ];

    let latest_migration = migrations.iter().map(|m| m.version).max().unwrap_or(0);

    #[tauri::command]
    fn show_main_window(app: tauri::AppHandle) {
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.show();
            let _ = w.set_focus();
        }
        if let Some(popup) = app.get_webview_window("tray-popup") {
            let _ = popup.hide();
        }
        if let Some(ctx) = app.get_webview_window("tray-context") {
            let _ = ctx.hide();
        }
    }

    #[tauri::command]
    fn quit_app(app: tauri::AppHandle) {
        app.exit(0);
    }

    tauri::Builder::default()
        // Tray windows have fixed sizes set in tray.rs — exclude them so a stale
        // saved size (e.g. physical px from a high-DPI monitor) isn't restored over it.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_denylist(&["tray-popup", "tray-context"])
                .build(),
        )
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        // Ngay sau single-instance: đổi file DB khi đang khôi phục, trước khi có ai mở nó.
        .plugin(backup::init(latest_migration))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_autostart::Builder::new().args(vec!["--autolaunch"]).build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:atomic.db", migrations)
                .build(),
        )
        .setup(|app| {
            tray::setup_tray(app)?;
            // Tauri chỉ gán icon 16×16 (frame đầu của icon.ico) cho cửa sổ — nạp lại đúng size theo DPI.
            #[cfg(windows)]
            if let Some(w) = app.get_webview_window("main") {
                win_icon::apply_window_icons(&w);
            }
            let is_autolaunch = std::env::args().any(|a| a == "--autolaunch");
            if !is_autolaunch {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.restore_state(
                        StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED,
                    );
                    let _ = w.show();
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            match event {
                tauri::WindowEvent::CloseRequested { api, .. } => {
                    let _ = window.hide();
                    api.prevent_close();
                }
                tauri::WindowEvent::Focused(false)
                    if matches!(window.label(), "tray-popup" | "tray-context") =>
                {
                    let _ = window.hide();
                }
                // Cửa sổ sang màn hình khác DPI → nạp lại icon đúng size.
                #[cfg(windows)]
                tauri::WindowEvent::ScaleFactorChanged { .. } if window.label() == "main" => {
                    if let Some(w) = window.app_handle().get_webview_window("main") {
                        win_icon::apply_window_icons(&w);
                    }
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            show_main_window,
            quit_app,
            backup::backup_list,
            backup::backup_now,
            backup::backup_restore,
            backup::backup_restore_outcome
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
