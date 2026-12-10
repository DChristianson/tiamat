# The EmulatorJS bundle for the Enkidu page (site/enkidu.html): the EmulatorJS 4.3.0-pre front end
# plus FCEUmm cores built by the enkidu branch of https://github.com/DChristianson/libretro-fceumm
# (upstream FCEUmm + the Family BASIC and Subor keyboard $4017 fixes and the Subor backquote, Pause
# and NumLock key map fix; .github/workflows/emulatorjs.yml there
# pins every build input). `make site` downloads it into build/downloads, checks the hash, and
# unpacks it into build/site/js/emulatorjs/.
#
# To update: push a new enkidu-v* tag in the fork, then set the URL and the hash from the release's
# .sha256 asset here.
EMULATORJS_URL := https://github.com/DChristianson/libretro-fceumm/releases/download/enkidu-v3/enkidu-emulatorjs-enkidu-v3.zip
EMULATORJS_SHA256 := f775e9ab3c61a60ee21efb6fd52201e0bfbb6489567831b765c89095760e5e72
