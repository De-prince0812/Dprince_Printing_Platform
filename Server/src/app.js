import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import verifyOrigin from "./middleware/verifyOrigin.js";
import staffRoutes from "./modules/staffs/routes/staff.routes.js";
import customerAccountRoutes from "./modules/users/routes/customer-account.routes.js";

// Importing routes
import healthRoutes from "./routes/health.routes.js";
import authRoutes from "./modules/users/routes/auth.routes.js";
import auditRoutes from "./modules/audit/routes/audit.routes.js";
import accountRoutes from "./modules/users/routes/account.routes.js";
import notificationRoutes from "./modules/notifications/routes/notification.routes.js";
import fileRoutes from "./modules/files/routes/file.routes.js";
import fileAccessRoutes from "./modules/files/routes/file-access.routes.js";
import publicServiceRoutes, {
  adminServiceRoutes,
} from "./modules/serviceCatalogue/routes/service.route.js";
import orderRoutes from "./modules/orders/routes/order.routes.js";
import bankAccountRoutes from "./modules/payments/routes/bank-account.routes.js";

// Importing the error handler middleware
import errorHandler from "./middleware/errorHandler.js";
import notFound from "./middleware/notFound.js";


const app = express();

// Security headers
app.use(helmet());

//Allow requests from the Next.js frontend
app.use(
    cors({
    origin: process.env.CLIENT_URL || "http://localhost:3000",
    credentials: true,
    })
);

// Parse incoming JSON requests
app.use(express.json());

// Parse incoming cookies
app.use(cookieParser());
app.use(verifyOrigin);

// API routes
app.use("/api", healthRoutes);
app.use("/api/auth", authRoutes);
// app.use("/api/audit", auditRoutes);
app.use("/api/audit-logs", auditRoutes);
app.use("/api/account", accountRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/admin/staff", staffRoutes);
app.use("/api/customers", customerAccountRoutes);
app.use("/api/admin/files", fileRoutes);
app.use("/api/files", fileAccessRoutes);
app.use("/api/services", publicServiceRoutes);
app.use("/api/admin/services", adminServiceRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/payment-accounts", bankAccountRoutes);

// Error handling middleware
app.use(notFound);
app.use(errorHandler);

export default app;
