// Blocks changing or deleting a saved record. With allowSave, only save() may change it.
export const protect = (schema, { allowSave = false } = {}) => {
  const refuse = () => { throw new Error("Quotation records cannot be changed this way or deleted."); };
  for (const op of ["updateOne", "updateMany", "findOneAndUpdate", "findOneAndReplace", "replaceOne", "deleteOne", "deleteMany", "findOneAndDelete"]) {
    schema.pre(op, { document: false, query: true }, async function () { refuse(); });
  }
  schema.pre("deleteOne", { document: true, query: false }, async function () { refuse(); });
  if (!allowSave) schema.pre("save", async function () { if (!this.isNew) refuse(); });
};
