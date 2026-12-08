import { WorkerEntrypoint } from "cloudflare:workers"
import {
  getScoutVersion,
  getSensorScript,
  handleFetch,
  runInternalScan,
  type Env,
  type InternalScanOptions,
  type SensorScriptOptions
} from "./router.ts"

export default class ScoutWorker extends WorkerEntrypoint<Env> {
  override fetch(request: Request): Promise<Response> {
    return handleFetch(request, this.env)
  }

  scan(url: string, opts?: InternalScanOptions) {
    return runInternalScan(this.env, url, opts)
  }

  sensorScript(opts?: SensorScriptOptions) {
    return getSensorScript(opts)
  }

  version() {
    return getScoutVersion()
  }
}
