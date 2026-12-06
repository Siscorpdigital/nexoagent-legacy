import { prisma } from "@/lib/prisma";

/**
 * Mantiene una fila en `Usuario` (id = id de Supabase) para que las claves
 * foráneas de otros modelos (tickets, mensajes, etc.) sigan funcionando aunque
 * la autenticación real la lleve Supabase.
 *
 * Nota: NO se asigna `empresaId` porque en la BD `Usuario.empresaId` es único
 * (1 usuario por empresa) y aquí hay varios usuarios en la única empresa. El
 * `empresaId` de la sesión se resuelve aparte con getEmpresaId().
 */
export async function ensureUsuario(
  id: string,
  email: string,
  nombre: string,
): Promise<void> {
  // Ya comprobado en esta instancia: no repite la consulta en cada página.
  const g = globalThis as unknown as { __pfUsuariosSync?: Set<string> };
  const conocidos = (g.__pfUsuariosSync ??= new Set<string>());
  if (conocidos.has(id)) return;

  const existing = await prisma.usuario.findUnique({
    where: { id },
    select: { id: true },
  });
  if (!existing) {
    await prisma.usuario.create({
      data: { id, email, nombre, rol: "PROVEEDOR" },
    });
  }
  if (conocidos.size > 1000) conocidos.clear();
  conocidos.add(id);
}
