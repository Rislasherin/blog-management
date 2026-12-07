import app from "./app.js";
import { connectDB, disconnectDB } from "./infrastructure/database/connection/connection.js";
import logger from "./infrastructure/logging/PinoLogger.js";
import { env } from "./infrastructure/config/env.js";

const PORT = env.PORT;

export const startServer = async () => {
  await connectDB();

  const server = app.listen(PORT, () => {
    logger.info(`Server running in [${env.NODE_ENV}] mode on port ${PORT}`);
  });

  const handleShutdown = (signal: string): void => {
    logger.info(`Received ${signal}. Starting graceful shutdown...`);

    server.close(() => {
      logger.info("HTTP server closed. No longer accepting connections.");
      disconnectDB()
        .then(() => {
          logger.info("Graceful shutdown completed.");
          process.exit(0);
        })
        .catch((err: unknown) => {
          logger.error({ err }, "Error during graceful shutdown");
          process.exit(1);
        });
    });

    // Forceful exit timeout after 10s if requests fail to drain
    setTimeout(() => {
      logger.error("Could not close active connections in time. Forcefully terminating process.");
      process.exit(1);
    }, 10000).unref();
  };

  process.on("SIGTERM", () => handleShutdown("SIGTERM"));
  process.on("SIGINT", () => handleShutdown("SIGINT"));

  process.on("unhandledRejection", (reason: unknown) => {
    logger.error({ err: reason }, "Unhandled Promise Rejection detected");
  });

  process.on("uncaughtException", (error: Error) => {
    logger.fatal({ err: error }, "Uncaught Exception detected. Terminating process.");
    process.exit(1);
  });

  return server;
};

// Start server on execution
startServer().catch((error: unknown) => {
  logger.fatal({ err: error }, "Failed to start server");
  process.exit(1);
});

export default startServer;