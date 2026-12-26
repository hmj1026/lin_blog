import "./load-env.js";
import { createPrismaClient } from "../src/lib/prisma-client";

async function main() {
  const prisma = createPrismaClient(process.env.DATABASE_URL);
  const users = await prisma.user.findMany({
    select: { email: true, role: true, password: true },
  });
  console.log(users.map((u) => ({ ...u, pw_len: u.password.length })));
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
