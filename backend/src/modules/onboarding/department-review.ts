import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "../../database/prisma.js";
import { ApiError } from "../../utils/api-error.js";

const departmentName = z.string().trim().min(1).max(120);
const descriptionField = z.string().trim().max(2000).optional();
const descriptions: Record<string, string> = {
  "Full-time": "Employees who work the organization’s full-time schedule.",
  "Part-time": "Employees who work fewer hours than the full-time schedule.",
  Contract: "Workers engaged under a contract for a defined scope or period.",
  Temporary: "Employees hired for a limited period or temporary assignment.",
  Accountant: "Maintains financial records and prepares accounts and reports.",
  "Administrative Executive": "Coordinates office administration and provides operational support.",
  "HR Executive": "Supports recruitment, employee relations and HR operations.",
  "IT Support Executive": "Resolves technical issues and supports workplace systems.",
  "Marketing Executive": "Coordinates marketing campaigns and promotional activities.",
  "Operations Manager": "Oversees day-to-day operations and improves operational processes.",
  "Sales Executive": "Develops customer relationships and manages sales opportunities.",
  "Software Engineer": "Designs, develops and maintains software applications.",
  "QA Analyst": "Tests software and reports quality issues.",
  "Production Supervisor": "Coordinates production schedules and supervises production teams.",
  "Machine Operator": "Operates and monitors production equipment.",
  "Store Manager": "Manages store operations, staff and sales.",
  "Sales Associate": "Assists customers and supports retail sales.",
  Administration: "Coordinates office operations, records and administrative support.",
  Finance: "Manages budgets, accounting and financial reporting.",
  "Human Resources": "Manages recruitment, employee relations, performance and HR policies.",
  "Information Technology": "Maintains technology systems and supports employees with technical issues.",
  Marketing: "Plans campaigns, market research and brand communications.",
  Operations: "Coordinates day-to-day operations and process improvements.",
  Sales: "Manages customer relationships and sales activities.",
  Engineering: "Designs, develops and maintains products and systems.",
  "Quality Assurance": "Tests products and verifies that they meet quality standards.",
  Production: "Plans and oversees manufacturing activities.",
  "Quality Control": "Inspects materials and finished goods for quality.",
  Inventory: "Tracks stock levels and coordinates replenishment.",
  "Customer Service": "Responds to customer questions and resolves service issues.",
};
const storedList = z.array(z.object({ id: z.uuid(), name: departmentName, suggested: z.boolean(), description: descriptionField })
  .transform((row) => ({ ...row, description: row.description ?? (row.suggested ? descriptions[row.name] ?? "" : "") })));
const changes = z.object({
  version: z.number().int().nonnegative(),
  departments: z.array(z.object({ id: z.uuid().optional(), name: departmentName, description: descriptionField })).min(1),
});
const industryDepartments: Record<string, string[]> = {
  "IT & Software": ["Engineering", "Quality Assurance"],
  Manufacturing: ["Production", "Quality Control"],
  "Retail & Wholesale": ["Inventory", "Customer Service"],
};

const versionFields = {
  departments: "departmentReviewVersion", designations: "designationReviewVersion", employmentTypes: "employmentTypeReviewVersion",
} as const;
type ReviewKind = keyof typeof versionFields;
const designationSuggestions: Record<string, string[]> = {
  "IT & Software": ["Software Engineer", "QA Analyst"],
  Manufacturing: ["Production Supervisor", "Machine Operator"],
  "Retail & Wholesale": ["Store Manager", "Sales Associate"],
};

export async function loadDepartmentReview(organization: { id: string; industry: string | null; departmentReviewVersion: number; designationReviewVersion?: number; employmentTypeReviewVersion?: number }, kind: ReviewKind = "departments") {
  if (kind === "employmentTypes") {
    if (organization.employmentTypeReviewVersion === -1) {
      const suggestions = ["Full-time", "Part-time", "Contract", "Temporary"];
      const types = [...suggestions, "Intern", "Apprentice"].map((name) => ({ id: randomUUID(), name, suggested: suggestions.includes(name) }));
      await prisma.organization.updateMany({ where: { id: organization.id, employmentTypeReviewVersion: -1 },
        data: { employmentTypeReviewVersion: 0, employmentTypes: types } });
    }
    const row = await prisma.organization.findUniqueOrThrow({ where: { id: organization.id }, select: { employmentTypeReviewVersion: true, employmentTypes: true } });
    return { version: row.employmentTypeReviewVersion, employmentTypes: storedList.parse(row.employmentTypes) };
  }
  if (kind === "designations") {
    if (organization.designationReviewVersion === -1) {
      const names = ["Accountant", "Administrative Executive", "HR Executive", "IT Support Executive", "Marketing Executive", "Operations Manager", "Sales Executive",
        ...(designationSuggestions[organization.industry ?? ""] ?? [])];
      await prisma.organization.updateMany({ where: { id: organization.id, designationReviewVersion: -1 },
        data: { designationReviewVersion: 0, designations: names.map((name) => ({ id: randomUUID(), name, suggested: true })) } });
    }
    const row = await prisma.organization.findUniqueOrThrow({ where: { id: organization.id }, select: { designationReviewVersion: true, designations: true } });
    return { version: row.designationReviewVersion, designations: storedList.parse(row.designations) };
  }
  if (organization.departmentReviewVersion < 0) {
    const names = ["Administration", "Finance", "Human Resources", "Information Technology", "Marketing", "Operations", "Sales",
      ...(industryDepartments[organization.industry ?? ""] ?? [])];
    await prisma.organization.updateMany({
      where: { id: organization.id, departmentReviewVersion: -1 },
      data: { departmentReviewVersion: 0, departments: names.map((name) => ({ id: randomUUID(), name, suggested: true })) },
    });
  }
  const row = await prisma.organization.findUniqueOrThrow({ where: { id: organization.id },
    select: { departmentReviewVersion: true, departments: true } });
  return { version: row.departmentReviewVersion, departments: storedList.parse(row.departments) };
}

export async function saveDepartmentReview(organizationId: string, input: unknown, kind: ReviewKind = "departments") {
  const item = { departments: "department", designations: "designation", employmentTypes: "employment type" }[kind];
  const body = z.record(z.string(), z.unknown()).parse(input);
  const { version, departments } = changes.parse({ version: body.version, departments: body[kind] });
  const row = await prisma.organization.findUniqueOrThrow({ where: { id: organizationId },
    select: { departments: true, departmentReviewVersion: true, departmentsReviewed: true, designations: true, designationReviewVersion: true, employmentTypes: true, employmentTypeReviewVersion: true } });
  const conflict = () => new ApiError("The list changed. Reopen the review to load the latest list.", 409);
  const isDepartment = kind === "departments";
  const versionField = versionFields[kind];
  if (row[versionField] !== version) throw conflict();
  const existing = storedList.parse(row[kind]);
  const original = new Map(existing.map((item) => [item.id, item]));
  let addedOrEdited = false;
  const names = new Set<string>();
  const updated = departments.map(({ id, name, description }) => {
    const previous = id ? original.get(id) : undefined;
    if (id && !previous) throw new ApiError(`Unknown or repeated ${item}.`, 400);
    if (id) original.delete(id);
    if (names.has(name.toLowerCase())) throw new ApiError(`Each ${item} must have a different name.`, 400);
    names.add(name.toLowerCase());
    const text = description ?? previous?.description ?? "";
    if (!previous || previous.name !== name || previous.description !== text) addedOrEdited = true;
    return { id: id ?? randomUUID(), name, description: text, suggested: previous?.name === name && previous.description === text && previous.suggested };
  });
  if ((isDepartment ? row.departmentsReviewed : version > 0) && !addedOrEdited && original.size === 0) return { version, [kind]: existing, reviewed: true };
  const saved = await prisma.organization.updateMany({ where: { id: organizationId, [versionField]: version },
    data: { [kind]: updated, [versionField]: { increment: 1 }, ...(isDepartment && { departmentsReviewed: true }) } });
  if (!saved.count) throw conflict();
  return { version: version + 1, [kind]: updated, reviewed: true };
}
