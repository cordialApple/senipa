import type { Metadata } from 'next';
import { DemoSession } from '@/components/DemoSession';

export const metadata: Metadata = { title: 'Senipa Demo' };

export default function DemoPage() {
  return <DemoSession />;
}
