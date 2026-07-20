# How to Save and Restore Checkpoints

This is your "save game" system for the project. Since we don't have git installed, 
we use folder copies.

---

## Where Your Checkpoints Live

All your project versions are in:
```
C:\Users\lfgjnp\OneDrive - amazon.com\Kiro Projects\
```

Your checkpoints are just copies of the main folder with a label:
- `Full Text Shortcut - Chrome` ← the LIVE working version
- `Full Text Shortcut - Chrome - CHECKPOINT v2.0 working pipeline` ← your first save point

---

## How to Save a New Checkpoint

1. Open PowerShell (or ask Kiro to do it)
2. Run this command (change the label at the end to describe what you're saving):

```powershell
$source = "C:\Users\lfgjnp\OneDrive - amazon.com\Kiro Projects\Full Text Shortcut - Chrome"
$dest = "C:\Users\lfgjnp\OneDrive - amazon.com\Kiro Projects\Full Text Shortcut - Chrome - CHECKPOINT your label here"
Copy-Item -Path $source -Destination $dest -Recurse
```

Or just ask me: "Save a checkpoint called [whatever]"

---

## How to Restore a Checkpoint (Go Back in Time)

If something breaks and you want to undo everything back to a save point:

1. Rename or delete the current `Full Text Shortcut - Chrome` folder
2. Rename your checkpoint folder to `Full Text Shortcut - Chrome`

In PowerShell:
```powershell
$live = "C:\Users\lfgjnp\OneDrive - amazon.com\Kiro Projects\Full Text Shortcut - Chrome"
$checkpoint = "C:\Users\lfgjnp\OneDrive - amazon.com\Kiro Projects\Full Text Shortcut - Chrome - CHECKPOINT v2.0 working pipeline"

# Move current version aside
Rename-Item $live "$live - BROKEN $(Get-Date -Format 'yyyy-MM-dd')"

# Restore checkpoint as the live version
Copy-Item -Path $checkpoint -Destination $live -Recurse
```

3. Go to `chrome://extensions` and reload the extension

---

## How to See All Your Checkpoints

Open File Explorer and go to:
```
C:\Users\lfgjnp\OneDrive - amazon.com\Kiro Projects\
```

Any folder starting with `Full Text Shortcut - Chrome - CHECKPOINT` is a save point.

---

## Current Checkpoints

| Checkpoint | What It Contains |
|---|---|
| `CHECKPOINT v2.0 working pipeline` | Working Bedrock AI processing, DOCX export, popup UI with article list |

---

## Tips

- Save a checkpoint before any big change (like building the dashboard)
- Label them clearly so you know what state they represent
- They sync to OneDrive automatically since they're in your OneDrive folder
- You can delete old checkpoints if they pile up and you don't need them
