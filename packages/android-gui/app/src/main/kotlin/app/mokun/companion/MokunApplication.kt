package app.mokun.companion

import android.app.Application
import app.mokun.companion.graph.AppGraph

class MokunApplication : Application() {
    lateinit var graph: AppGraph
        private set

    override fun onCreate() {
        super.onCreate()
        graph = AppGraph.create(this)
    }
}
