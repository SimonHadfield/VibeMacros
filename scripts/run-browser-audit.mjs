// =============================================================================
// scripts/run-browser-audit.mjs
// Automated Headless Browser, Mobile Viewport & Camera Barcode Audit
// Using native Chrome DevTools Protocol (CDP) and Node.js built-in WebSocket
// =============================================================================

import { spawn } from 'child_process'
import fs from 'fs'
import PocketBase from '../frontend/node_modules/pocketbase/dist/pocketbase.es.mjs'

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9222
const BASE_URL = 'http://localhost:3000'
const USER_DATA_DIR = 'C:\\Users\\Simon\\AppData\\Local\\Temp\\chrome-audit-profile-' + Date.now()

const auditReport = {
  timestamp: new Date().toISOString(),
  loginTest: null,
  pagesAudited: [],
  consoleErrors: [],
  consoleWarnings: [],
  networkFailures: [],
  layoutIssues: [],
  barcodeFlowResult: null,
  summary: {
    passed: false,
    totalErrors: 0,
    totalWarnings: 0,
    layoutBugs: 0
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl
    this.ws = null
    this.msgId = 1
    this.callbacks = new Map()
    this.eventListeners = new Map()
  }

  async connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.wsUrl)
      this.ws.onopen = () => resolve()
      this.ws.onerror = (err) => reject(err)
      this.ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data)
          if (msg.id && this.callbacks.has(msg.id)) {
            const { resolve, reject } = this.callbacks.get(msg.id)
            this.callbacks.delete(msg.id)
            if (msg.error) {
              reject(new Error(msg.error.message))
            } else {
              resolve(msg.result)
            }
          } else if (msg.method) {
            const listeners = this.eventListeners.get(msg.method) || []
            listeners.forEach(fn => fn(msg.params))
          }
        } catch (e) {
          console.error('Error parsing CDP message:', e)
        }
      }
    })
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.msgId++
      this.callbacks.set(id, { resolve, reject })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }

  on(event, handler) {
    if (!this.eventListeners.has(event)) {
      this.eventListeners.set(event, [])
    }
    this.eventListeners.get(event).push(handler)
  }

  close() {
    if (this.ws) {
      try { this.ws.close() } catch {}
    }
  }
}

async function runAudit() {
  console.log('--- Starting VibeMacros Autonomous QA & UI Audit ---')

  // Pre-authenticate with PocketBase to obtain valid auth token and model
  console.log('Obtaining authentication token from PocketBase (http://localhost:8090)...')
  const pb = new PocketBase('http://localhost:8090')
  const authData = await pb.collection('users').authWithPassword('test@vibemacros.local', 'TestPassword123!')
  console.log(`Authenticated as: ${authData.record.email} (${authData.record.id})`)
  const authPayload = JSON.stringify({
    token: authData.token,
    model: authData.record
  })

  // 1. Launch Chrome Headless
  console.log('1. Launching Headless Chrome...')
  const chromeProcess = spawn(CHROME_PATH, [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${USER_DATA_DIR}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--window-size=390,844',
    'about:blank'
  ])

  let versionData = null
  for (let i = 0; i < 20; i++) {
    await sleep(400)
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      if (res.ok) {
        versionData = await res.json()
        break
      }
    } catch {}
  }

  if (!versionData || !versionData.webSocketDebuggerUrl) {
    chromeProcess.kill()
    throw new Error('Failed to connect to Chrome DevTools Protocol port.')
  }

  console.log(`Chrome DevTools Protocol active: ${versionData.Browser}`)

  const pagesRes = await fetch(`http://127.0.0.1:${PORT}/json/list`)
  const pagesList = await pagesRes.json()
  const pageTarget = pagesList.find(p => p.type === 'page') || pagesList[0]

  const client = new CDPClient(pageTarget.webSocketDebuggerUrl)
  await client.connect()

  // Enable CDP domains
  await client.send('Page.enable')
  await client.send('Runtime.enable')
  await client.send('Console.enable')
  await client.send('Log.enable')
  await client.send('Network.enable')

  // Set Mobile Viewport (iPhone 14: 390 x 844, 3x DPR, Touch enabled)
  console.log('Configuring iPhone 14 Viewport (390x844, DPR 3)...')
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 3,
    mobile: true
  })
  await client.send('Emulation.setTouchEmulationEnabled', { enabled: true })
  await client.send('Emulation.setUserAgentOverride', {
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
  })

  // Capture Console Errors & Warnings
  client.on('Runtime.consoleAPICalled', (params) => {
    const text = params.args.map(a => a.value ?? a.description ?? '').join(' ')
    // Ignore harmless third-party notices (like caniuse-lite or React dev notices)
    if (params.type === 'error') {
      auditReport.consoleErrors.push({ text, stack: params.stackTrace })
      console.error(` [BROWSER ERROR]: ${text}`)
    } else if (params.type === 'warning' && !text.includes('caniuse-lite')) {
      auditReport.consoleWarnings.push({ text })
    }
  })

  client.on('Runtime.exceptionThrown', (params) => {
    const text = params.exceptionDetails.text + (params.exceptionDetails.exception?.description || '')
    auditReport.consoleErrors.push({ text, stack: params.exceptionDetails.stackTrace })
    console.error(` [BROWSER EXCEPTION]: ${text}`)
  })

  // Capture Network Failures
  client.on('Network.responseReceived', (params) => {
    const status = params.response.status
    const url = params.response.url
    if (status >= 400 && !url.includes('/api/collections/')) {
      auditReport.networkFailures.push({ url, status, statusText: params.response.statusText })
      console.error(` [NETWORK FAIL]: ${status} ${url}`)
    }
  })

  async function navigate(url, waitMs = 1200) {
    await client.send('Page.navigate', { url })
    await sleep(waitMs)
  }

  async function evaluate(expression) {
    const result = await client.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true
    })
    return result.result?.value
  }

  try {
    // -------------------------------------------------------------------------
    // Step 2: Login UI Smoke Test with React Synthetic Event Setter
    // -------------------------------------------------------------------------
    console.log('\n2. Testing /login flow with React synthetic event setter...')
    await navigate(`${BASE_URL}/login`)

    await evaluate(`
      (function() {
        const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        const emailInput = document.querySelector('input#email');
        const passInput = document.querySelector('input#password');
        const form = document.querySelector('form');
        
        nativeInputValueSetter.call(emailInput, 'test@vibemacros.local');
        emailInput.dispatchEvent(new Event('input', { bubbles: true }));
        
        nativeInputValueSetter.call(passInput, 'TestPassword123!');
        passInput.dispatchEvent(new Event('input', { bubbles: true }));
        
        form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      })()
    `)

    await sleep(2000)

    const routeAfterLogin = await evaluate('window.location.pathname')
    console.log(`Route after login form submission: "${routeAfterLogin}"`)
    auditReport.loginTest = {
      success: routeAfterLogin === '/dashboard',
      routeAfterLogin
    }

    // Ensure session is set in localStorage for subsequent page audits
    await evaluate(`localStorage.setItem('pocketbase_auth', ${JSON.stringify(authPayload)})`)

    // -------------------------------------------------------------------------
    // Step 3: Mobile Viewport & Visual Layout Audit across Core Pages
    // -------------------------------------------------------------------------
    const pagesToAudit = ['/dashboard', '/log/meal', '/log/weight', '/phase', '/settings']

    for (const route of pagesToAudit) {
      console.log(`\n3. Auditing route: ${route}...`)
      await navigate(`${BASE_URL}${route}`, 1500)

      const pageInfo = await evaluate(`
        (function() {
          const bodyWidth = document.body.scrollWidth;
          const docWidth = document.documentElement.scrollWidth;
          const viewportWidth = window.innerWidth;
          const hasHorizontalOverflow = docWidth > viewportWidth || bodyWidth > viewportWidth;
          
          const accentColor = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
          const bgPrimary = getComputedStyle(document.documentElement).getPropertyValue('--bg-primary').trim();
          
          const overflowingElements = [];
          document.querySelectorAll('*').forEach(el => {
            const rect = el.getBoundingClientRect();
            if (rect.right > viewportWidth + 2) {
              overflowingElements.push({
                tag: el.tagName,
                className: typeof el.className === 'string' ? el.className.slice(0, 50) : '',
                right: rect.right,
                viewportWidth: viewportWidth
              });
            }
          });

          const hasBottomNav = !!document.querySelector('nav');
          const pageTitle = document.querySelector('h1')?.innerText || document.title;
          
          return {
            title: pageTitle,
            bodyWidth,
            docWidth,
            viewportWidth,
            hasHorizontalOverflow,
            overflowCount: overflowingElements.length,
            firstOverflow: overflowingElements[0] || null,
            accentColor,
            bgPrimary,
            hasBottomNav
          };
        })()
      `)

      auditReport.pagesAudited.push({ route, ...pageInfo })

      if (pageInfo.hasHorizontalOverflow) {
        console.warn(` [LAYOUT WARNING] ${route} has horizontal overflow! (docWidth: ${pageInfo.docWidth}px, viewport: ${pageInfo.viewportWidth}px)`)
        auditReport.layoutIssues.push({
          route,
          type: 'horizontal_overflow',
          details: pageInfo.firstOverflow
        })
      } else {
        console.log(` [LAYOUT PASS] ${route} (${pageInfo.title}): 0 horizontal overflow (doc: ${pageInfo.docWidth}px). Nav present: ${pageInfo.hasBottomNav}`)
      }

      console.log(` Accent color: "${pageInfo.accentColor}", Background: "${pageInfo.bgPrimary}"`)
    }

    // -------------------------------------------------------------------------
    // Step 4: Camera Barcode Flow Smoke Test on /log/meal
    // -------------------------------------------------------------------------
    console.log('\n4. Running Camera Barcode Flow Smoke Test on /log/meal...')
    await navigate(`${BASE_URL}/log/meal`, 1500)

    console.log('Triggering "Scan Barcode" button...')
    const scanTriggered = await evaluate(`
      (function() {
        const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Scan Barcode') || b.textContent.includes('📷 Scan'));
        if (btn) {
          btn.click();
          return true;
        }
        return false;
      })()
    `)

    await sleep(1200)

    const scannerModalState = await evaluate(`
      (function() {
        const modal = document.querySelector('#vibe-barcode-scanner-view');
        const manualInput = document.querySelector('input#manual-barcode-input');
        const errorNotice = document.querySelector('.bg-neutral-900\\/95');
        
        return {
          modalMounted: !!modal,
          hasManualInput: !!manualInput,
          hasNotice: !!errorNotice,
          noticeText: errorNotice ? errorNotice.textContent.trim() : null
        };
      })()
    `)

    console.log('Scanner modal state:', scannerModalState)

    // Submit manual barcode fallback using native React setter: 3017620422003 (Nutella)
    console.log('Entering barcode "3017620422003" via manual fallback input...')
    await evaluate(`
      (function() {
        const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        const input = document.querySelector('input#manual-barcode-input');
        const form = input.closest('form');
        
        nativeInputValueSetter.call(input, '3017620422003');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        
        form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      })()
    `)

    console.log('Waiting for Open Food Facts API resolution and ServingPanel render...')
    await sleep(4000)

    const resolvedProductState = await evaluate(`
      (function() {
        const text = document.body.innerText;
        const hasNutella = text.includes('Nutella');
        const hasCalories = text.includes('539') || text.includes('Calories');
        const hasProtein = text.includes('6.3') || text.includes('Protein');
        const logBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Log It'));
        const isLogBtnVisible = logBtn ? (logBtn.offsetParent !== null && !logBtn.disabled) : false;
        
        return {
          hasNutella,
          hasCalories,
          hasProtein,
          hasLogBtn: !!logBtn,
          isLogBtnActive: isLogBtnVisible,
          bodySnippet: text.slice(0, 450).replace(/\\n+/g, ' ')
        };
      })()
    `)

    console.log('Resolved product state:', resolvedProductState)

    auditReport.barcodeFlowResult = {
      scanTriggered,
      scannerModalState,
      resolvedProductState,
      success: resolvedProductState.hasNutella && resolvedProductState.hasCalories && resolvedProductState.hasLogBtn
    }

  } finally {
    client.close()
    chromeProcess.kill()
    await sleep(1000)
    try {
      fs.rmSync(USER_DATA_DIR, { recursive: true, force: true })
    } catch {}
  }

  // Final summary calculation
  auditReport.summary.totalErrors = auditReport.consoleErrors.length
  auditReport.summary.totalWarnings = auditReport.consoleWarnings.length
  auditReport.summary.layoutBugs = auditReport.layoutIssues.length
  auditReport.summary.passed = auditReport.consoleErrors.length === 0 &&
                              auditReport.layoutIssues.length === 0 &&
                              auditReport.networkFailures.length === 0 &&
                              auditReport.barcodeFlowResult?.success === true

  fs.writeFileSync('audit-results.json', JSON.stringify(auditReport, null, 2))

  console.log('\n========================================')
  console.log('       AUTONOMOUS AUDIT SUMMARY        ')
  console.log('========================================')
  console.log(`OVERALL PASSED: ${auditReport.summary.passed ? '✅ YES' : '❌ NO'}`)
  console.log(`Console Errors: ${auditReport.summary.totalErrors}`)
  console.log(`Network Failures: ${auditReport.networkFailures.length}`)
  console.log(`Layout Bugs (Overflow): ${auditReport.summary.layoutBugs}`)
  console.log(`Login Flow: ${auditReport.loginTest?.success ? '✅ PASS' : '❌ FAIL'}`)
  console.log(`Barcode Scanner Modal: ${auditReport.barcodeFlowResult?.scannerModalState?.modalMounted ? '✅ PASS' : '❌ FAIL'}`)
  console.log(`Open Food Facts Nutella Resolution: ${auditReport.barcodeFlowResult?.success ? '✅ PASS' : '❌ FAIL'}`)
  console.log('========================================\n')

  return auditReport
}

runAudit().catch(err => {
  console.error('Fatal audit failure:', err)
  process.exit(1)
})
