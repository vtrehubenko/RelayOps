import { ActivityPage } from '../../../components/delivery-activity';
export default async function Deliveries({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string }>;
}) {
  const { filter } = await searchParams;
  return (
    <ActivityPage initialFilter={filter === 'pending' || filter === 'successful' ? filter : ''} />
  );
}
