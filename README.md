# Organisation Tools

A Joplin plugin to keep a large note collection healthy: find notes whose attachments are missing,
merge duplicate notes, keep the notebook tree tidy, archive notes in one click, and run routine
profile maintenance.

> **The plugin's interface is in French.** Menu items, settings and report notes are in French;
> this page gives the English meaning of each one.

Desktop (Windows, macOS, Linux) and mobile (Android). A few features are desktop only, as noted
below. Requires Joplin 3.7 or later.

## Where to find it

- **Tools > Organisation** (desktop) or the **Organisation** panel (mobile) lists all commands.
- **Archiver** (Archive) and **Supprimer** (Delete) buttons in the note toolbar; Archive is also in
  the note list context menu.
- **Replier le carnet** (Fold a notebook) and **Transférer le carnet** (Transfer a notebook, desktop)
  in the notebook context menu and the note toolbar.
- Settings: **Options > Plugins > Organisation Tools**, one section per feature.

Reports are written as notes in a notebook named `Organisation - <sync account>` (or
`Organisation - <profile name>` without a sync account), shared by all your synced devices.

## Features

### Contrôle des ressources (Resource check)

Checks every note's attachments. A note with at least one missing attachment gets the tag
`/auto/rsrcs manquantes`, removed once the attachment is back. Notes that are fine get no tag: each
run is logged in the plugin's log file (`organisation-tools.log`, in the profile folder).

On desktop, a file is also counted as missing when its size does not match, or when it is the
error message (`{"error":"Not found…"}`) that the sync server sometimes saves instead of the file.

Missing attachments are listed in the note **Ressources introuvables**, with a link to each note.
Each device remembers which notes it has already checked, and only checks the others on the next
run. A note is checked on every device, since attachments do not always sync with the notes.

- **Recheck one note**: add the tag `/auto/force control ressources`. The next check rechecks the
  note, writes the result in the note **Forced check**, and removes the tag.
- **Recheck everything**: tick *Recontrôler toutes les notes au prochain contrôle*.
- **Local search** (desktop, off by default): searches folders you choose for a file with the same
  name, or the attachment id, and the exact same size. A match is put back in place under the same
  id, so the note works again and the next sync uploads the file.
- **Automatic run** (off by default): at startup, or every N hours.

### Déduplication (Deduplication)

Finds notes with identical content. For each group it keeps one note (complete attachments first,
then the most recently updated), copies the tags of the others onto it, and **moves the others to
the trash**. Notes that are nearly identical (99 % similar by default) are only tagged
`dedup-quasi-doublon` for you to review; they are never merged. Optionally, every examined note
gets the tag `/auto/dedup ok` (setting *Étiqueter les notes examinées*, off by default); otherwise the
run is only logged.

There is no dry run. Run it manually, and only once you have a backup.

### Archiver (Archive)

![Archive button in the note toolbar](https://raw.githubusercontent.com/mariusmos/joplin-brain/main/screenshots/archive-button.png)

Moves the selected notes to `Archives/archive_<year>`. The path is configurable, with the
variables `{YYYY}`, `{YY}`, `{MM}` and `{DD}`, and missing notebooks are created. The date used can
be the archive date (default), the creation date or the last update. Each archived note gets the
tag `ntbk: <original notebook>`, so you can still tell where it came from. Each move is logged.
Archiving can be turned off with the *Activer l'archivage* setting: the button and menu entries
disappear after restarting Joplin.

### Supprimer (Delete)

**Supprimer** button in the note toolbar, next to **Archiver**: moves the selected notes to Joplin's
trash in one click, without a confirmation dialog. They can be restored from the trash. Each
deletion is logged.

### Replier le carnet (Fold a notebook)

Moves notes one level up: each note gets the tag `ntbk: <its notebook>`, then moves to the parent of
that notebook. Right-click a notebook to fold all its notes (sub-notebooks are left as they are), or
use it on the selected notes with the **Replier le carnet** button in the note toolbar, the note list
context menu or Tools > Organisation. Notes in a top-level notebook stay where they are. The emptied
notebook is kept. Each move is logged.

### Transférer le carnet (Transfer a notebook), desktop only

Copies a notebook, with its sub-notebooks, to another profile: right-click the notebook, or use the
**Transférer le carnet** button in the note toolbar. You choose this Joplin or the secondary Joplin
(the instance started with `--alt-instance-id=1`), then the target profile. The notebook is exported
as a JEX file into the target profile's inbox, and the original notebook is renamed with the suffix
`_exporté`. Organisation Tools must be installed in the target profile: it imports the file when the
profile is opened, or within 30 seconds if it is already open. Imported files are kept in the
plugin's data folder (`transfer-inbox/done`).

### Maintenance générale (General maintenance)

Runs the maintenance tasks ticked in its settings, manually or at startup (off by default):

- rotate the profile's log files (`log.txt`, the plugin's log, the Web Clipper log) once they reach
  5 MB, keeping 5 zipped archives (desktop);
- start a synchronisation (on by default);
- write report notes: notebook list (on by default), sync status per device (*Gestion de
  profile*, on by default), installed plugins and their settings (desktop, off by default);
- move notes without a notebook to a notebook of your choice (off by default);
- Structure enforcement and empty notebooks, below (off by default).

### Structure enforcement

You list the notebooks allowed at the root in a note named **Structure**, in the `Organisation`
notebook:

```
Notebook: Projects
Notebook: Personal
Inbox: Inbox
```

Any other root notebook is moved, with its content, into the `Inbox:` notebook. The archive root
(`Archives`) and the `Organisation` notebook are never moved.

### Supprimer les carnets vides (Delete empty notebooks)

Moves notebooks that contain no note, in any sub-notebook, to the trash. The notebooks listed in
the Structure note and the plugin's own notebooks are kept. It does not run during a sync, nor
after a sync that ended with errors, because a notebook can look empty while its notes are still
arriving.

### Carnet recovery (Notebook recovery)

Moves a notebook, chosen by name, into the notebook set for notes without a notebook (`! Inbox` by
default), for example after a sync left it under a parent that no longer exists.

### Journal organisation

Every change made to your notebooks or notes (moves, deletions, archiving, repaired attachments)
is logged in the note **Journal organisation**, with the date and the device.

## What the plugin changes

| Feature | Changes | Default |
|---|---|---|
| Resource check | adds and removes its own tags; local search replaces missing attachment files | manual; local search off |
| Deduplication | moves duplicate notes to the trash, copies tags | manual only |
| Archive | moves notes, creates notebooks, adds the `ntbk: …` tag | on click |
| Delete | moves notes to the trash, no confirmation | on click |
| Fold a notebook | adds the `ntbk: …` tag, moves notes to the parent notebook | on click |
| Transfer a notebook | renames the notebook (`_exporté`); in the target profile, imports it | on click |
| Structure enforcement | moves root notebooks | off |
| Delete empty notebooks | moves empty notebooks to the trash | off |
| Notes without a notebook | moves those notes | off |
| Log rotation | archives and empties log files | in General maintenance |

Everything that goes to the trash can be restored from Joplin's trash. As with any tool that edits
notes in bulk, keep a backup (for example with Joplin's Backup plugin) before the first run.

## Feedback

Bug reports and suggestions: https://github.com/mariusmos/joplin-brain/issues

## License

GPL-3.0-or-later. See [LICENSE](LICENSE).
