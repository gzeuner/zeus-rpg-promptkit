'use strict';

/**
 * Zeus Project Intelligence — Community contracts, store, content, search (ZPI-02..05).
 *
 * ZPI-02: contracts, reason codes, validators, fixtures, contract test kit.
 * ZPI-03: KnowledgeStore SPI + SQLite metadata provider, locks, migrations.
 * ZPI-04: content-addressed store, trusted roots, path controls (GC design-only).
 * ZPI-05: Search SPI + Community lexical provider (Lucene layout/schema).
 * ZPI-06: Snapshot + incremental update engine (diff, invalidation, atomic publish).
 * ZPI-07: RPG/IBM i analyzer baseline (parser adapters, spans, unresolved model).
 * ZPI-08: Retrieval + context assembly (hybrid lexical/graph, token budgets).
 * Track C: portable snapshot export packaging, offline corpora, embeddings default off.
 *
 * Entitled operations are integrated through the same public registrar. CLI/MCP thin adapters: ZPI-11.
 */

const constants = require('./constants');
const CONTRACT_IDS = require('./contractIds');
const contracts = require('./contracts');
const helpers = require('./helpers');
const fixtures = require('./fixtures');
const validate = require('./validate');
const { runProjectIntelligenceContractTests } = require('./contractTestKit');
const store = require('./store');
const content = require('./content');
const search = require('./search');
const engine = require('./engine');
const analyzers = require('./analyzers');
const retrieval = require('./retrieval');
const knowledgeFirst = require('./knowledgeFirst');
const adapters = require('./adapters');
const portableExport = require('./export');
const corpora = require('./corpora');
const entitled = require('./entitled');
const processIntelligence = require('./process');
const { openSharedKnowledge } = require('./sharedKnowledge');

module.exports = {
  // Vocabulary
  ...constants,
  CONTRACT_IDS,

  // Schemas
  PROJECT_INTELLIGENCE_SCHEMAS: contracts.PROJECT_INTELLIGENCE_SCHEMAS,
  projectSchema: contracts.projectSchema,
  snapshotSchema: contracts.snapshotSchema,
  sourceUnitSchema: contracts.sourceUnitSchema,
  sourceSpanSchema: contracts.sourceSpanSchema,
  symbolSchema: contracts.symbolSchema,
  relationshipSchema: contracts.relationshipSchema,
  analyzerRunSchema: contracts.analyzerRunSchema,
  evidenceSchema: contracts.evidenceSchema,
  summarySchema: contracts.summarySchema,
  diagnosticSchema: contracts.diagnosticSchema,
  contextPackageSchema: contracts.contextPackageSchema,
  operationResultSchema: contracts.operationResultSchema,
  businessProcessSchema: contracts.businessProcessSchema,
  processVersionSchema: contracts.processVersionSchema,
  processStepSchema: contracts.processStepSchema,
  processClaimSchema: contracts.processClaimSchema,
  processRelationshipSchema: contracts.processRelationshipSchema,
  glossaryEntrySchema: contracts.glossaryEntrySchema,
  processQueryResultSchema: contracts.processQueryResultSchema,
  processRoleViewSchema: contracts.processRoleViewSchema,
  processEvaluationResultSchema: contracts.processEvaluationResultSchema,

  // Helpers
  isSafeRelativePath: helpers.isSafeRelativePath,
  isSha256Hex: helpers.isSha256Hex,
  validateProvenance: helpers.validateProvenance,

  // Validation API
  registerProjectIntelligenceSchemas: validate.registerProjectIntelligenceSchemas,
  createProjectIntelligenceRegistry: validate.createProjectIntelligenceRegistry,
  validateProjectIntelligenceContract: validate.validateProjectIntelligenceContract,
  createValidators: validate.createValidators,

  // Fixtures + contract test kit
  fixtures,
  runProjectIntelligenceContractTests,

  // Business Process Intelligence vertical slice (ZPI process 10-12)
  process: processIntelligence,
  discoverProcessCandidates: processIntelligence.discoverProcessCandidates,
  buildProcessDescription: processIntelligence.buildProcessDescription,
  buildProcessDescriptionPrompt: processIntelligence.buildProcessDescriptionPrompt,
  reviewProcessDescription: processIntelligence.reviewProcessDescription,
  publishProcessDescription: processIntelligence.publishProcessDescription,
  validateProcessCandidate: processIntelligence.validateProcessCandidate,
  listProcesses: processIntelligence.listProcesses,
  describeProcess: processIntelligence.describeProcess,
  queryProcesses: processIntelligence.queryProcesses,
  assessProcessFreshness: processIntelligence.assessProcessFreshness,
  buildProcessRoleView: processIntelligence.buildProcessRoleView,
  chatProcess: processIntelligence.chatProcess,
  evaluateProcessCatalog: processIntelligence.evaluateProcessCatalog,
  buildProcessAnswerRegression: processIntelligence.buildProcessAnswerRegression,
  readProcessAnswerRegressionCorpus: processIntelligence.readProcessAnswerRegressionCorpus,
  buildProcessAnswerDrift: processIntelligence.buildProcessAnswerDrift,
  buildProcessAnswerReview: processIntelligence.buildProcessAnswerReview,
  readProcessAnswerRegressionResult: processIntelligence.readProcessAnswerRegressionResult,
  impactProcess: processIntelligence.impactProcess,
  diffProcess: processIntelligence.diffProcess,
  readProcessCatalog: processIntelligence.readProcessCatalog,
  resolveProcessCatalogPath: processIntelligence.resolveCatalogPath,
  buildGlossaryCatalog: processIntelligence.buildGlossaryCatalog,
  validateGlossaryCatalog: processIntelligence.validateGlossaryCatalog,
  listGlossaryEntries: processIntelligence.listGlossaryEntries,
  resolveGlossaryTerm: processIntelligence.resolveGlossaryTerm,
  resolveGlossaryMentions: processIntelligence.resolveGlossaryMentions,
  readGlossaryCatalog: processIntelligence.readGlossaryCatalog,
  resolveGlossaryCatalogPath: processIntelligence.resolveGlossaryCatalogPath,

  // Knowledge store (ZPI-03)
  store,
  createProjectKnowledgeStore: store.createProjectKnowledgeStore,
  openProjectKnowledgeStore: store.openProjectKnowledgeStore,
  KnowledgeStoreError: store.KnowledgeStoreError,
  probeNodeSqlite: store.probeNodeSqlite,

  // Content store (ZPI-04)
  content,
  createContentStore: content.createContentStore,
  openContentStoreFromKnowledgeRoot: content.openContentStoreFromKnowledgeRoot,
  canonicalizeContent: content.canonicalizeContent,
  sha256Hex: content.sha256Hex,
  describeContentGarbageCollection: content.describeContentGarbageCollection,
  runContentGarbageCollection: content.runContentGarbageCollection,

  // Search (ZPI-05)
  search,
  createSearchProvider: search.createSearchProvider,
  openSearchProvider: search.openSearchProvider,

  // Snapshot engine (ZPI-06)
  engine,
  createSnapshotEngine: engine.createSnapshotEngine,
  openSharedKnowledge,
  openSnapshotEngine: engine.openSnapshotEngine,
  createBaselineAnalyzer: engine.createBaselineAnalyzer,
  planInventoryDiff: engine.planInventoryDiff,
  planInvalidation: engine.planInvalidation,
  buildSourceInventory: engine.buildSourceInventory,

  // RPG/IBM i analyzer (ZPI-07)
  analyzers,
  createRpgAnalyzer: analyzers.createRpgAnalyzer,

  // Retrieval / context (ZPI-08)
  retrieval,
  createProjectRetriever: retrieval.createProjectRetriever,
  assembleContextPackage: retrieval.assembleContextPackage,
  expandNeighborhood: retrieval.expandNeighborhood,
  seedIdsFromHits: retrieval.seedIdsFromHits,
  allocateBudgetSlices: retrieval.allocateBudgetSlices,
  packBucket: retrieval.packBucket,

  // Community-neutral first point to check for source-backed legacy knowledge.
  knowledgeFirst,
  createKnowledgeFirstService: knowledgeFirst.createKnowledgeFirstService,
  inspectKnowledgeFirst: knowledgeFirst.inspectKnowledgeFirst,
  syncKnowledgeFirst: knowledgeFirst.syncKnowledgeFirst,
  lookupKnowledgeFirst: knowledgeFirst.lookupKnowledgeFirst,
  locateKnowledgeFirst: knowledgeFirst.locateKnowledgeFirst,

  // CLI/MCP thin adapters (ZPI-11) — capability present/absent only
  adapters,
  discoverProjectIntelligenceCapabilities: adapters.discoverProjectIntelligenceCapabilities,
  executeProjectIntelligenceOperation: adapters.executeProjectIntelligenceOperation,
  listProjectKnowledgeMcpTools: adapters.listProjectKnowledgeMcpTools,
  COMMERCIAL_CAPABILITY_IDS: adapters.COMMERCIAL_CAPABILITY_IDS,
  PUBLIC_OPERATIONS: adapters.PUBLIC_OPERATIONS,

  // Track C — portable export packaging
  export: portableExport,
  PORTABLE_PACKAGE_SCHEMA: portableExport.PORTABLE_PACKAGE_SCHEMA,
  PORTABLE_PACKAGE_KIND: portableExport.PORTABLE_PACKAGE_KIND,
  exportPortableSnapshotPackage: portableExport.exportPortableSnapshotPackage,
  openPortableSnapshotPackage: portableExport.openPortableSnapshotPackage,
  CONTRIBUTION_PACKAGE_SCHEMA: portableExport.CONTRIBUTION_PACKAGE_SCHEMA,
  CONTRIBUTION_PACKAGE_KIND: portableExport.CONTRIBUTION_PACKAGE_KIND,
  CONTRIBUTION_PACKAGE_FILES: portableExport.CONTRIBUTION_PACKAGE_FILES,
  createContributionPackage: portableExport.createContributionPackage,
  writeContributionPackage: portableExport.writeContributionPackage,
  openContributionPackage: portableExport.openContributionPackage,
  CONTRIBUTION_GATE_CODES: portableExport.CONTRIBUTION_GATE_CODES,
  validateContributionPackage: portableExport.validateContributionPackage,
  reconcileContribution: portableExport.reconcileContribution,
  stageContributionPackage: portableExport.stageContributionPackage,
  readStagedContribution: portableExport.readStagedContribution,
  transitionStagedContribution: portableExport.transitionStagedContribution,
  planStagingCleanup: portableExport.planStagingCleanup,
  cleanupStagedContributions: portableExport.cleanupStagedContributions,
  EXCHANGE_SCHEMA: portableExport.EXCHANGE_SCHEMA,
  EXCHANGE_KIND: portableExport.EXCHANGE_KIND,
  EXCHANGE_LAYOUT: portableExport.EXCHANGE_LAYOUT,
  EXCHANGE_REASON_CODES: portableExport.EXCHANGE_REASON_CODES,
  createContributionAcceptanceReceipt: portableExport.createContributionAcceptanceReceipt,
  writeContributionExchange: portableExport.writeContributionExchange,
  openContributionExchange: portableExport.openContributionExchange,
  PUBLICATION_SCHEMA: portableExport.PUBLICATION_SCHEMA,
  PUBLICATION_KIND: portableExport.PUBLICATION_KIND,
  PUBLICATION_REASON_CODES: portableExport.PUBLICATION_REASON_CODES,
  ContributionPublicationError: portableExport.ContributionPublicationError,
  publishContributionExchange: portableExport.publishContributionExchange,
  PROVIDER_CONTRIBUTION_SCHEMA: portableExport.PROVIDER_CONTRIBUTION_SCHEMA,
  PROVIDER_CONTRIBUTION_KIND: portableExport.PROVIDER_CONTRIBUTION_KIND,
  PROVIDER_CONTRIBUTION_REASON_CODES: portableExport.PROVIDER_CONTRIBUTION_REASON_CODES,
  ProviderContributionError: portableExport.ProviderContributionError,
  createProviderContribution: portableExport.createProviderContribution,
  createProviderContributionPackage: portableExport.createProviderContributionPackage,
  REQUIRED_GATES: portableExport.REQUIRED_GATES,
  VERIFICATION_RECEIPT_SCHEMA: portableExport.VERIFICATION_RECEIPT_SCHEMA,
  VERIFICATION_RECEIPT_KIND: portableExport.VERIFICATION_RECEIPT_KIND,
  VERIFICATION_RECEIPT_REASON_CODES: portableExport.VERIFICATION_RECEIPT_REASON_CODES,
  VerificationReceiptError: portableExport.VerificationReceiptError,
  createVerificationReceipt: portableExport.createVerificationReceipt,
  validateVerificationReceipt: portableExport.validateVerificationReceipt,

  // Track C — offline corpora fixtures
  corpora,
  listCorpora: corpora.listCorpora,
  getCorpus: corpora.getCorpus,
  materializeCorpus: corpora.materializeCorpus,

  // Track C — embeddings policy (default off)
  EMBEDDINGS_DEFAULT_ENABLED: search.EMBEDDINGS_DEFAULT_ENABLED,
  resolveEmbeddingPolicy: search.resolveEmbeddingPolicy,

  // Unified optional operations. These reuse the Community engines above and
  // add explicit entitlement/resource-policy checks without replacing the
  // Community contract and storage APIs.
  entitled,
  entitledProjectIntelligence: entitled,
  registerProjectIntelligenceModule: entitled.registerProjectIntelligenceModule,
  buildDescriptor: entitled.buildDescriptor,
  createProjectKnowledge: entitled.createProjectKnowledge,
  fullIndex: entitled.fullIndex,
  incrementalUpdate: entitled.incrementalUpdate,
  queryKnowledge: entitled.queryKnowledge,
  impactAnalysis: entitled.impactAnalysis,
  buildContextPackage: entitled.buildContextPackage,
  inspectSnapshot: entitled.inspectSnapshot,
  verifyIntegrity: entitled.verifyIntegrity,
  validateTrustedRoots: entitled.validateTrustedRoots,
  evaluateResourcePolicy: entitled.evaluateResourcePolicy,
  cloneDefaultResourcePolicy: entitled.cloneDefaultResourcePolicy,
  ENTITLED_MODULE_ID: entitled.MODULE_ID,
  ENTITLED_MODULE_VERSION: entitled.MODULE_VERSION,
  ENTITLED_CAPABILITY_IDS: entitled.CAPABILITY_IDS,
  ENTITLED_NON_CLAIMS: entitled.NON_CLAIMS,
  ENTITLED_NON_CLAIM_MESSAGES: entitled.NON_CLAIM_MESSAGES,
  ENTITLED_DEFAULT_RESOURCE_POLICY: entitled.DEFAULT_RESOURCE_POLICY,
};
