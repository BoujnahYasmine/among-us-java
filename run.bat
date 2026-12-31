@echo off
rem Builds and starts the STAR CREW web server, then opens the game in your browser.
rem Options:  --debug (start with 2 players)   --port 7778   --code ABCDEF   --no-browser
cd /d "%~dp0"
call build.bat || (pause & exit /b 1)
java -jar StarCrew.jar %*
pause
