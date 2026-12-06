import { cache } from "react";
import { prisma } from "@/lib/prisma";

/**
 * Empresa por id, consultada UNA sola vez por petición aunque la pidan el layout
 * y la página a la vez (antes cada uno hacía su propia consulta idéntica).
 */
export const getEmpresa = cache(async (id: string) => prisma.empresa.findUnique({ where: { id } }));
