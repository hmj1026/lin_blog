/** 可在瀏覽器端使用的公開介面；不可匯入 Prisma 或模組組合根（index.ts）。 */
export {
  findServicesProblems, keepPublishedServices, serviceId, SERVICES_LIMITS, servicesPageSchema, toServicesView,
  type Service, type ServicesPage, type ServicesView,
} from "./domain/services-page";
