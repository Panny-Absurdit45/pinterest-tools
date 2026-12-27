# <img src="icon128.png" width="40" align="absmiddle" alt="Icon"> - Pinterest Tools

A side panel to download pins, turn a board into a PDF and save selected pins to another board.


![Side panel](screenshots/01-side-panel.png)

## Features

- **Download pins** – from the page you're on. On a board it goes through every section and makes a subfolder for each one.
- **Board PDF** – one image per page, sections included.
- **Save to another board** – click the pins you want and save them to one of your boards or sections.
- **History** – downloaded pins are remembered so they are not downloaded twice. You can export it, import it or clear it.

## Usage

### Download

Open a Pinterest page, choose a folder name and how many new pins you want, then press **Download from this page**. The images end up inside your Downloads.

![Downloaded folders](screenshots/02-download-folders.png)

### Board PDF

Open the main page of a board and press **Make PDF (open the board first)**. Big boards take a while.

![Board PDF](screenshots/03-board-pdf.png)

### Save selected pins

1. Turn on **Selection mode** and click the pins.
2. Press **Load my boards**, choose a board and, if you want, a section.
3. Press **Save selected**.

![Selecting pins](screenshots/04-select-pins.png)

## Important notes

- **It changes your account.** Save selected adds pins to your boards.
- It uses internal, undocumented Pinterest APIs, so it may break.
- Automation may be against Pinterest's terms and could get your account limited. Use it at your own risk.
- Video pins only give the preview image.
- Pins belong to their creators.
- Not affiliated with Pinterest.

## Privacy and disclosures

- No accounts of its own, no payments, no ads and no telemetry. Nothing is sent to me.
- It works inside your logged in Pinterest tab and gets the images from Pinterest.
- History and options stay in your browser, and the files are saved on your computer.

## Installation

1. Download this repo (`Code` → `Download ZIP`) and unzip it
2. Open `chrome://extensions` and turn on **Developer mode**
3. Click **Load unpacked** and select the folder

## Development

Plain JavaScript with no build step. If you want to change something for whatever you need, edit the files, then reload the extension in `chrome://extensions`.

## ⚠️ Disclaimer

This extension is still under development: it may have errors and it will change over time.

## License

[MIT](LICENSE) – made by [Panny-Absurdit45](https://github.com/Panny-Absurdit45).