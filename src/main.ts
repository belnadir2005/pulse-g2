import './ui/styles.css'
import { PulseG2Controller } from './hud/controller'
import { mountCompanionUi } from './ui/companion'

const controller = new PulseG2Controller()

// Mount Companion WebView immediately (0ms) so UI never waits on native bridge
mountCompanionUi(controller)

// Connect EvenHub SDK bridge (native G2 / simulator or standalone web mirror)
void controller.connectBridge()

window.addEventListener('beforeunload', () => {
  controller.cleanup()
})
