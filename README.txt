CHAMONIX RACING - LOCAL MULTIPLAYER TEST

WHAT THIS BUILD ADDS
- Create a private room and share its room code.
- Join the same room from another browser/computer.
- Up to 8 players per room.
- Other players' cars are shown in the same world and their positions are synchronized.
- Your existing local map/car file loading and 1 km checkpoints are retained.

IMPORTANT
This is the first LAN/local multiplayer test build. Each player must select the same compatible map GLB and a car GLB on their own computer. It uses the selected local car model as the visual for other racers. Race positions are synchronized; this prototype does not yet have server-authoritative physics, synchronized countdown/results, matchmaking, or anti-cheat.

SETUP (Windows)
1. Install Node.js LTS if it is not installed.
2. Extract this folder.
3. Open Command Prompt inside the extracted chamonix-multiplayer folder.
4. Run: npm install
5. Run: npm start
6. Open http://localhost:3000 in Chrome/Edge. Do not open index.html directly.
7. Select your map GLB and car GLB files.
8. One player clicks CREATE ROOM. Share the displayed room code.
9. Other players enter that code and click JOIN ROOM.
10. Everyone selects their car and clicks OPEN GARAGE, then drives.

TESTING ON TWO BROWSERS ON THE SAME PC
Open http://localhost:3000 in two separate browser windows/profiles. Create in one and join from the other.

TESTING ON TWO COMPUTERS ON THE SAME WI-FI
Run the server on the host PC. Find its LAN IPv4 address using ipconfig. The second PC must open http://HOST-LAN-IP:3000. In index.html, change the Socket.IO connection address from http://localhost:3000 to http://HOST-LAN-IP:3000 before using the second PC. Allow Node.js through Windows Firewall on private networks.

This is local network testing, not public internet deployment. Public online play needs a hosted server and HTTPS/WSS configuration.
