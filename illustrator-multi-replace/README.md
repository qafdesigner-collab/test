# Multi Replace — Adobe Illustrator Panel

Illustrator के लिए एक panel (extension) जो **एक साथ कई words** replace करता है।
जैसे: `Unit 1 → Unit 5`, `Unit 2 → Unit 8` … सब एक ही click में।
Panel Illustrator में tab की तरह खुला रहता है — बार-बार open नहीं करना पड़ता।

## Features

- **Rows**: हर row में *Find* और *Replace with* — जितनी चाहिए उतनी rows (`+ Add row`, या आखिरी box में Enter दबाएँ)
- **Bulk paste**: पूरी list एक बार में paste करें — `Unit 1 => Unit 5` या Excel के दो columns (Tab)
- **Count**: replace करने से पहले देखें कितने matches मिले
- **Replace All**: सब pairs एक साथ, एक ही pass में
- **Whole word only** (default ON): `Unit 1` बदलने पर `Unit 10` **नहीं** बदलेगा
- **Match case**: capital/small letters का फर्क रखना हो तो
- **Apply to**: Active document / सिर्फ Selected objects / सभी open documents
- **Saved lists**: अपनी lists नाम से save करें, dropdown से दोबारा load करें
- **Import / Export**: list को `.txt` / `.csv` file में save या load करें
- Text की **font, size, colour वैसे ही रहते हैं** — सिर्फ शब्द बदलता है
- Chain problem नहीं होती: `Unit 1→Unit 5` और `Unit 5→Unit 8` दोनों हों तो पुराना `Unit 1`, `Unit 5` ही बनेगा (`Unit 8` नहीं)
- Groups के अंदर का text, area text, text on path — सब cover होता है
- Locked/hidden objects skip हो जाते हैं (status में गिनती दिखती है)

## Install

Illustrator CC 2015 और उसके बाद के सभी versions (2020 – 2026) पर चलता है।

**Windows:** Illustrator बंद करें → `install-windows.bat` पर double-click करें।

**Mac:** Illustrator बंद करें → `install-mac.command` पर double-click करें
(अगर Mac मना करे तो right-click → Open, या Terminal में `bash install-mac.command`)।

फिर Illustrator खोलें → **Window → Extensions → Multi Replace**।
Panel को किसी भी दूसरे panel के साथ drag करके dock कर सकते हैं।

> Installer एक setting (`PlayerDebugMode = 1`) on करता है ताकि बिना signature वाला
> यह extension Illustrator में load हो सके। यह Adobe का standard तरीका है।

### Manual install (अगर script न चले)

1. `MultiReplace` folder को यहाँ copy करें:
   - Windows: `C:\Users\<आपका नाम>\AppData\Roaming\Adobe\CEP\extensions\`
   - Mac: `~/Library/Application Support/Adobe/CEP/extensions/`
2. PlayerDebugMode on करें:
   - Windows: `regedit` → `HKEY_CURRENT_USER\Software\Adobe\CSXS.11` (और `CSXS.12`) में
     String value `PlayerDebugMode` = `1`
   - Mac Terminal: `defaults write com.adobe.CSXS.11 PlayerDebugMode 1` (और 12 के लिए भी)
3. Illustrator restart करें।

## Use कैसे करें

1. Panel में rows भरें: Find = `Unit 1`, Replace with = `Unit 5` …
2. **Count** दबाकर देखें कितने मिले।
3. **Replace All** दबाएँ।
4. गलती हो तो `Ctrl+Z` / `Cmd+Z` (या File → Revert)। बड़े काम से पहले file save कर लें।

Bulk list format (`example-list.txt` देखें):

```
Unit 1 => Unit 5
Unit 2 => Unit 8
Unit 3 => Unit 9
# '#' से शुरू line ignore होती है
पुराना शब्द => नया शब्द
```

किसी शब्द को हटाना हो तो `शब्द =>` लिखें (आगे खाली)।

## Files

```
MultiReplace/
  CSXS/manifest.xml     panel की settings
  index.html            panel UI
  css/style.css
  js/main.js            panel logic
  jsx/hostscript.jsx    Illustrator में replace करने वाला code
install-windows.bat
install-mac.command
example-list.txt
```
