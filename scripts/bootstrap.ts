import "dotenv/config";
import { bootstrap } from "../src/db/bootstrap";

bootstrap()
  .then(() => {
    console.log("[engdeck] database is up to date");
    process.exit(0);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
