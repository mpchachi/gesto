# Homebrew cask for Gesto. This repository doubles as its own tap:
#
#   brew tap mpchachi/gesto https://github.com/mpchachi/gesto
#   brew install --cask gesto
#
cask "gesto" do
  version :latest
  sha256 :no_check

  url "https://github.com/mpchachi/gesto/releases/latest/download/Gesto_universal.dmg"
  name "Gesto"
  desc "Control your Mac with hand gestures: pinch to dictate, thumbs up to send"
  homepage "https://github.com/mpchachi/gesto"

  depends_on macos: ">= :monterey"

  app "Gesto.app"

  # Ad-hoc signed until notarization is enabled: let Gatekeeper open it.
  postflight do
    system_command "/usr/bin/xattr",
                   args: ["-dr", "com.apple.quarantine", "#{appdir}/Gesto.app"],
                   sudo: false
  end

  uninstall quit:       "app.gesto.mac",
            launchctl:  "Gesto"

  zap trash: [
    "~/Library/Application Support/app.gesto.mac",
    "~/Library/Caches/app.gesto.mac",
    "~/Library/LaunchAgents/Gesto.plist",
    "~/Library/Preferences/app.gesto.mac.plist",
    "~/Library/WebKit/app.gesto.mac",
  ]
end
