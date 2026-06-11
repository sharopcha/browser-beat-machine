import { spawn, type ChildProcess } from 'node:child_process'
import path from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * Auto-launch the native trackpad-pressure helper (helper/) alongside the dev
 * server. macOS only; skip with PUSH_NO_HELPER=1. First run compiles the Swift
 * package (~1 min); later runs start instantly.
 */
function pushHelper(): Plugin {
  let child: ChildProcess | null = null
  return {
    name: 'push-helper',
    apply: 'serve',
    configureServer() {
      if (process.platform !== 'darwin' || process.env.PUSH_NO_HELPER) return
      child = spawn('swift', ['run', '-c', 'release'], {
        cwd: path.resolve('helper'),
        stdio: ['ignore', 'inherit', 'inherit'],
      })
      child.on('error', () => {
        console.warn('[push-helper] Swift toolchain not found — trackpad pressure disabled')
        child = null
      })
      const stop = () => {
        child?.kill('SIGTERM')
        child = null
      }
      process.once('exit', stop)
      process.once('SIGINT', stop)
      process.once('SIGTERM', stop)
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), pushHelper()],
  base: './',
})
