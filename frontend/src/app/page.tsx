'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { pb } from '@/lib/pocketbase'

export default function RootPage() {
  const router = useRouter()

  useEffect(() => {
    if (pb.authStore.isValid) {
      router.replace('/dashboard')
    } else {
      router.replace('/login')
    }
  }, [router])

  return null
}
