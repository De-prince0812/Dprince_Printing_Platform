import "dotenv/config";
import connectDB from "../config/database.js";
import Business from "../modules/businesses/models/business.model.js";
import Service from "../modules/serviceCatalogue/models/service.model.js";
import { slugify } from "../utils/slugify.js";
import { runInTransaction } from "../utils/transaction.js";
import { recordAudit } from "../modules/audit/audit.service.js";
import { AUDIT_ACTIONS } from "../modules/audit/auditActions.js";

const CATALOGUE = [
  { category: "printing_branding", name: "Large format prints", description: "Flex banners and stickers" },
  { category: "printing_branding", name: "DTF and 3D prints" },
  { category: "printing_branding", name: "Roll-up banners" },
  { category: "printing_branding", name: "Flyers" },
  { category: "printing_branding", name: "Jotters" },
  { category: "printing_branding", name: "Exercise books" },
  { category: "printing_branding", name: "Business cards" },
  { category: "printing_branding", name: "Customized nylon" },
  { category: "printing_branding", name: "Signages and billboards" },
  { category: "souvenirs_gifts", name: "Branded mugs" },
  { category: "souvenirs_gifts", name: "Frames" },
  { category: "souvenirs_gifts", name: "Throw pillows" },
  { category: "souvenirs_gifts", name: "Wall clocks" },
  { category: "souvenirs_gifts", name: "Keyholders" },
  { category: "souvenirs_gifts", name: "Aprons" },
  { category: "souvenirs_gifts", name: "Tote bags" },
  { category: "souvenirs_gifts", name: "Cufflinks" },
  { category: "souvenirs_gifts", name: "Paper bags" },
  { category: "souvenirs_gifts", name: "Branded pens" },
  { category: "souvenirs_gifts", name: "Branded t-shirts" },
  { category: "souvenirs_gifts", name: "Branded caps" },
  { category: "souvenirs_gifts", name: "Branded jackets" },

];

const run = async () => {
  try {
    await connectDB();

    const businesses = await Business.find({ isActive: true });
    if (businesses.length !== 1) {
      throw new Error(`Expected exactly one active business, found ${businesses.length}.`);
    }
    const business = businesses[0];

    let created = 0;
    let skipped = 0;

    for (const [index, item] of CATALOGUE.entries()) {
      const slug = slugify(item.name);

      if (await Service.exists({ businessId: business._id, slug })) {
        skipped += 1;
        continue;
      }

      await runInTransaction(async (session) => {
        const [service] = await Service.create(
          [
            {
              businessId: business._id,
              name: item.name,
              slug,
              description: item.description ?? "",
              category: item.category,
              sortOrder: (index + 1) * 10,
            },
          ],
          { session }
        );

        await recordAudit({
          actor: null, // the setup script, not a logged-in user
          businessId: business._id,
          action: AUDIT_ACTIONS.SERVICE_CREATED,
          targetType: "Service",
          targetId: service._id,
          changes: { name: service.name, category: service.category },
          reason: "Initial service catalogue loaded by the setup script",
          session,
        });
      });

      created += 1;
    }

    console.log(`Services created: ${created}, already present: ${skipped}.`);
    process.exit(0);
  } catch (error) {
    console.error("Seeding services failed:", error.message);
    process.exit(1);
  }
};

run();