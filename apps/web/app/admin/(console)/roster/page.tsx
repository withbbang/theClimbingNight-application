import type { Metadata } from 'next';

import { CsvImport } from '@/components/admin/roster/CsvImport';
import { RosterTable } from '@/components/admin/roster/RosterTable';

export const metadata: Metadata = { title: '명부' };

export default function AdminRosterPage() {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 p-8 lg:p-12">
      <h1 tabIndex={-1} className="text-2xl font-extrabold tracking-tight focus:outline-none">
        명부
      </h1>
      <div className="flex flex-col gap-10">
        <CsvImport />
        <RosterTable />
      </div>
    </div>
  );
}
