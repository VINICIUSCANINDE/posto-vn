import { redirect } from 'next/navigation';

// Endereço dos antigos links por e-mail; a nova senha agora é criada com o código.
export default function Page() {
  redirect('/esqueci-senha');
}
