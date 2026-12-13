package dev.azaeldrm.harns.terminal

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class HarnsTerminalModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("HarnsTerminal")
    View(HarnsTerminalView::class) {
      Events("onInput", "onResize", "onFontSize")
      Prop("theme") { view: HarnsTerminalView, theme: Map<String, Any?> -> view.setTheme(theme) }
      Prop("monochrome") { view: HarnsTerminalView, on: Boolean? -> view.setMonochrome(on == true) }
      Prop("fontSize") { view: HarnsTerminalView, sp: Int -> view.setFontSize(sp) }
      Prop("minFontSize") { view: HarnsTerminalView, sp: Int -> view.minFontSize = sp }
      Prop("maxFontSize") { view: HarnsTerminalView, sp: Int -> view.maxFontSize = sp }
      Prop("fontFamily") { view: HarnsTerminalView, name: String? -> view.setTypefaceName(name) }
      AsyncFunction("feed") { view: HarnsTerminalView, base64: String -> view.feed(base64) }
      AsyncFunction("reset") { view: HarnsTerminalView -> view.reset() }
      AsyncFunction("showKeyboard") { view: HarnsTerminalView -> view.post { view.showKeyboard() } }
    }
  }
}
