export interface FirebaseAccessResult {
  [key: string]: any;
}

export async function requestFirebaseAccess(
  action: string,
  payload: Record<string, unknown> = {},
  idToken?: string,
): Promise<FirebaseAccessResult> {
  const response = await fetch('/api/admin-entry', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
    },
    body: JSON.stringify({ action, ...payload }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'Não foi possível concluir a autenticação.');
  return result;
}
