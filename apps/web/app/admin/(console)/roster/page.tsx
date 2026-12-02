import type { Metadata } from 'next';

import { CsvImport } from '@/components/admin/roster/CsvImport';
import { RosterTable } from '@/components/admin/roster/RosterTable';

export const metadata: Metadata = { title: '명부' };

export default function AdminRosterPage() {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-10 p-8 lg:p-12">
      <CsvImport />
      <RosterTable />
    </div>
  );
}
