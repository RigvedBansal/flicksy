import { migrate } from "../../scripts/migrate";

export default async function setup() {
  await migrate(process.env.TEST_DATABASE_URL || "postgres://localhost:5432/flicksy_test", {
    reset: true,
    quiet: true,
  });
}
