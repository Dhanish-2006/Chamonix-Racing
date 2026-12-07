CHAMONIX RACING - COMPLETE 11-CAR PERMANENT GARAGE BUILD

This is a complete replacement project folder.
It includes:
- Node.js multiplayer server and package.json
- Updated index.html with automatic model loading
- Chamonix Alps map in the models folder
- All 11 cars in the models folder
- Old Toyota Supra FF model intentionally excluded

IMPORTANT: server.js serves the project root as static files, so the models
must be in ./models (not ./public/models). This ZIP is arranged correctly.

INSTALL:
1. Stop the old server with Ctrl+C.
2. Extract this ZIP.
3. Open the extracted chamonix-multiplayer folder in PowerShell.
   It is the folder containing package.json, server.js and index.html.
4. Run: npm install
5. Run: npm start
6. Open: http://localhost:3000

Do not run npm start from the outer extraction folder.
