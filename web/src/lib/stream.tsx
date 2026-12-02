import { useQueryClient } from '@tanstack/react-query'
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { RunEvent } from './types'

/**
 * One Server-Sent Events connection per browser tab, multiplexed to every subscriber.
 *
 * Browsers allow only six HTTP/1.1 connections per host. A dedicated EventSource per page would
 * pin two or more of them and can starve ordinary API requests, so the whole console shares the
 * global `/api/stream` feed and each view filters by `run_id`. EventSource reconnects on its own
 * and resumes from Last-Event-ID, so no audit event is missed across reconnects.
 */
type Listener = (event: RunEvent) => void

interface Bus {
  connected: boolean
  subscribe: (listener: Listener) => () => void
}

const BusContext = createContext<Bus>({ connected: false, subscribe: () => () => undefined })

export function EventBusProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  const listeners = useRef(new Set<Listener>())
  const [connected, setConnected] = useState(false)

  useEffect(() => {
    let source: EventSource | null = null
    let pending: number | undefined
    const refreshAll = () => {
      for (const key of ['runs', 'approvals', 'telemetry', 'events', 'memory', 'run', 'trace']) {
        client.invalidateQueries({ queryKey: [key] })
      }
    }
    const connect = () => {
      if (source) return
      source = new EventSource('/api/stream')
      source.onopen = () => setConnected(true)
      source.onerror = () => setConnected(false)
      source.addEventListener('run_event', (message) => {
        const event = JSON.parse((message as MessageEvent).data) as RunEvent
        listeners.current.forEach((listener) => listener(event))
        window.clearTimeout(pending)
        pending = window.setTimeout(() => {
          for (const key of ['runs', 'approvals', 'telemetry', 'events', 'memory']) {
            client.invalidateQueries({ queryKey: [key] })
          }
        }, 300)
      })
    }
    const disconnect = () => {
      source?.close()
      source = null
      setConnected(false)
    }
    // A page parked in the back/forward cache must not keep its stream open: frozen pages would
    // otherwise pin sockets from the browser's six-per-host pool and starve live requests.
    const onPageHide = () => disconnect()
    const onPageShow = (event: PageTransitionEvent) => {
      connect()
      if (event.persisted) refreshAll() // restored from bfcache: catch up on anything missed
    }
    connect()
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('pageshow', onPageShow)
    return () => {
      window.clearTimeout(pending)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('pageshow', onPageShow)
      disconnect()
    }
  }, [client])

  const bus = useRef<Bus>({ connected: false, subscribe: () => () => undefined })
  bus.current = {
    connected,
    subscribe: (listener) => {
      listeners.current.add(listener)
      return () => listeners.current.delete(listener)
    },
  }
  return <BusContext.Provider value={bus.current}>{children}</BusContext.Provider>
}

/** Subscribe to every audit event in the tab; returns whether the stream is connected. */
export function useActivityStream(onEvent?: Listener) {
  const bus = useContext(BusContext)
  const handler = useRef(onEvent)
  handler.current = onEvent
  useEffect(() => bus.subscribe((event) => handler.current?.(event)), [bus])
  return bus.connected
}

/** Live updates for one run: refetch its detail (and trace) whenever one of its events lands. */
export function useRunStream(runId: string | undefined) {
  const client = useQueryClient()
  const [lastEvent, setLastEvent] = useState<RunEvent | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const connected = useActivityStream((event) => {
    if (!runId || event.run_id !== runId) return
    setLastEvent(event)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      client.invalidateQueries({ queryKey: ['run', runId] })
      client.invalidateQueries({ queryKey: ['trace', runId] })
    }, 100)
  })
  useEffect(() => () => window.clearTimeout(timer.current), [])
  return { connected, lastEvent }
}
