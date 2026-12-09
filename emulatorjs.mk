# The EmulatorJS bundle for the Enkidu page (site/enkidu.html): the EmulatorJS 4.3.0-pre front end
# plus FCEUmm cores built by the enkidu branch of https://github.com/DChristianson/libretro-fceumm
# (upstream FCEUmm + the Family BASIC keyboard $4017 fix; .github/workflows/emulatorjs.yml there
# pins every build input). `make site` downloads it into build/downloads, checks the hash, and
# unpacks it into build/site/js/emulatorjs/.
#
# To update: push a new enkidu-v* tag in the fork, then set the URL and the hash from the release's
# .sha256 asset here.
EMULATORJS_URL := https://github.com/DChristianson/libretro-fceumm/releases/download/enkidu-v1/enkidu-emulatorjs-enkidu-v1.zip
EMULATORJS_SHA256 := ec24c677fef39246fca94da1481d9b1305543da0ac017e118a94081c0608d854
