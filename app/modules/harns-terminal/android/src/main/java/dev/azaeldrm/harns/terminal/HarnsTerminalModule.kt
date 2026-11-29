package dev.azaeldrm.harns.terminal

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class HarnsTerminalModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("HarnsTerminal")
    View(HarnsTerminalView::class) {
      Events("onInput", "onResize")
      Prop("theme") { view: HarnsTerminalView, theme: Map<String, Any?> -> view.setTheme(theme) }
      Prop("fontSize") { view: HarnsTerminalView, px: Int -> view.setFontSize(px) }
      Prop("fontFamily") { view: HarnsTerminalView, name: String? -> view.setTypefaceName(name) }
      AsyncFunction("feed") { view: HarnsTerminalView, base64: String -> view.feed(base64) }
      AsyncFunction("reset") { view: HarnsTerminalView -> view.reset() }
      AsyncFunction("showKeyboard") { view: HarnsTerminalView -> view.post { view.showKeyboard() } }
    }
  }
}
