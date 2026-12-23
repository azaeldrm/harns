package dev.azaeldrm.harns.phone

import android.app.Application
import android.content.Context
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package

/** Closes harns's memory in Application.onCreate: before any JS, also when a call from Hoxus starts harns without a screen. */
class HarnsPhonePackage : Package {
  override fun createApplicationLifecycleListeners(context: Context?) = listOf(object : ApplicationLifecycleListener {
    override fun onCreate(application: Application) = Phone(application).guardMemory()
  })
}
