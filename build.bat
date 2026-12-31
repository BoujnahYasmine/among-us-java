@echo off
rem Builds STAR CREW: compiles src\ into out\ , generates the map if missing, packages StarCrew.jar
cd /d "%~dp0"
if exist out rmdir /s /q out
javac -d out --release 17 -encoding UTF-8 -sourcepath src src\starcrew\Main.java src\starcrew\tools\MapGenerator.java || exit /b 1
if not exist assets\maps\station.tmx java -cp out starcrew.tools.MapGenerator assets\maps
jar --create --file StarCrew.jar --main-class starcrew.Main -C out .
exit /b 0
