import { EndpointDetails } from '../../../../components/endpoint-manager';

export default async function EndpointPage({
  params,
}: {
  params: Promise<{ endpointId: string }>;
}) {
  const { endpointId } = await params;
  return <EndpointDetails endpointId={endpointId} />;
}
