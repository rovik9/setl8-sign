# Historical pre-integration checkpoint — 2026-11-03

Superseded by REPORT.md, ORIGIN_HANDOFF.md and evidence/validation.json. The notes below record an earlier work state; they are not the final implementation/readiness status.

This is work state, not a completion report. Origin chat local 01a163e5-7a42-7e13-b9fd-418a3336624e. Human in this chat explicitly authorizes reporting there. Only /Users/rovik/Documents/setl8-sign writable; all other repos read-only. No actual operational key read/signature, RPC, submission, deployment/commit/push has occurred or been approved. Node22.23.2. Use apply_patch edits; graphify AST update required at final code checkpoint. Do not rerun accepted M1/M2/P30 campaigns or original six p30-actions groups.

## New scope from Origin

Implement ACTUAL bounded journal bridge in separate devnet-rehearsal scope/store, not an always-unavailable placeholder. Initial operational allowlist ONLY post_journal, one BTC Market/whole Close pair <=2 jobs, one genuine account, fee proposal10k/tx20k/run, priority0/rent0. Phase/payout/admin actions excluded. Run proposal <=60min and human grant deadline; independent per-message observation/context<=15s and current lease/blockhash remains strict. No extra funding. A1 already settled/excluded. Origin independently verified its200USDC with2 namedoperators; old owner-claim archive staysunchanged and new Origin review referenced separately.

Latest Origin directive: implement semantic grant (approval to implement only, no authority use) bound fixed P30tuple, revieweddev6, one genuine account/trader, actual trader-signed BTCMarket+wholeClose intents, canonical jobs/sourcepolicy, quantityceiling concretefinalplan, <=2jobs/20kfees/60min. Human finalconcretegrant canpermitfresh unsignedblockhashcompilation for exactdurablejobs. Preserve EVERY unsignedrevision. Unsigned-onlyrefresh mustdurablyprove no releasewaspossible andfenceoutobsolete revision. Once RELEASE_STARTED/signaturemight exist/submissionunknown, NO blockhash substitution or recycling ontimeout; reconcileoriginalsignedpacket. Need focusedtests unsignedrefreshvsunknown/signedreplacement. Current custody exact-message approval implementation must be extended accordingly (not silently relaxed).

Timingdirective: separate15s PRICE freshness atNEWinputadmission/commit from publication offullycommitted journalprefix. Committedvalidjournal canpublishlater fromretainedsourceevidence withfresh chain/head/blockhash/fee/signingcontext. SDKMeta.time<=finalizedClock+2; ifClocklags returnwaitingforfinalizedclock/retrywithinfiniteRPCbudget, doNOTaltertime/batch/usehostclock orpoisonjob. Addfocusedfixture.

## Accepted old evidence

All142protectedfiles fromp30-actions/evidence/preservation-before.json were verifiedunchanged before bridgework; verifyagainatend. This includes oldacceptedM1/M2/P30source/stores/proofs. Mainserviceoperationalalwaysunavailable. OldP30audit12stores16refusedfixture/19unavailableop,0sig0SIGNING_STARTED remainsunchanged. Earlier p30-actions opaque preflight6groups/45cases passed; no rerunneeded. p30-actions/REPORT.md+ORIGIN_HANDOFF.md describeearlierreview-onlycheckpoint and now need clearly superseding bridge report, not rewritingoldacceptedproof.

## Implemented new bridge files

p30-actions/bridge/contract.d.ts, policy.mjs, store.mjs, bridge.mjs, backend-map.mjs, backend-source.mjs, custody.mjs, reconcile.mjs, rpc-observer.mjs, reviewed-adapters.json, fence-golden.json, fixture-adapters.mjs, store-worker.mjs, bridge.test.mjs, .gitignore.

- Pure inspectJournal exactlegacy message/parser, soleconfigured9k payer, exactCU(optionalzero price), onelevinstruction, fixedtuple, exactSDK-normalizedappbytes/accountorder/globalprivileges, rawcanonicalbatch+start/end,2operatoraccounthead/image/context/fee checks; no phaseaction.
- JournalStore wraps M1Store operational forimmutabledecisions/audit, addsprivate append-only run/reservations/events/signature/RPC tables. SAME localSQLtransaction recordsdecision+reservation. Singletonrun/account, ordinalMarket0/Close1, full10kfeecapreservedperslot, requiresMarketFINALIZEDbeforeClose. No timeoutrecycle. Dedicated RELEASE_STARTED/SIGNED/UNKNOWN/FINALIZED states, signatureverifiedconfiguredkey, durablebefore return. Constructorrecover converts incomplete RELEASE_STARTED toUNKNOWN. NOTcrossDBatomic.
- Backend source uses fixed pinned executable/args dev3000 resolve-signing-work,8KiBstdin64KiBstdout2stimeout, no URI/DB/URL overrides. Async withPreparedWork, async guards.revalidate exactbodybefore atomicreservation/release. Originaloriginartifact only fromfixed contentaddressed evidence-inputs/origins/<sha>.json, O_NOFOLLOW/hash; missing=>blocked.
- Custody code actualsafe file checks+Ed25519 primitive, but fixed reviewed-adapters pins/keypath/approvalplan ABSENT, no operationalread. release checksrealreviewedmode+exactpinnedplan+freshfence then durablestartbeforekeyuse, verifies/signs/storesbefore returning. Errorafterstart=>UNKNOWN, noauto resign. No submissionpath. Currentplanexactmessage hashes needs semanticgrantextensionperlatestdirective.
- RPCcode actual fixedreviewedURLtransport, readGO planhash gatedabsent, approvedtypedreadersneeded.6methods/operator(genesis,multipleaccounts,height,isBlockhashValid,fee,simulation). Explicitunsignedpacket withzerosigs forsimulation,sigVerifyfalse,replaceRecentBlockhashfalse,innerInstructions/accounts. NoactualRPC. Fetch5stimeout/3MiBresponse/no redirects/retries. Durable64total32perop maxproposedcapbeforeeachcall,rawresponseBLOB/hashstored. Sourceprovenance hashes exactrawresponses (avoids unsafe rentEpoch/floats in genericcanonicalJSON). Freshnessstarttimeconservative. Typedreader implementation stillneeded.

## Backend exact wire agreement

/Users/rovik/Documents/setl8-back/contracts/devnet-signing-work-v1.d.ts SHAe929da1fe1b7bf787d995a8397f45382ef0d3e0a953132fce99a08aae499dbc2. RefSigningWorkRef exactrun/stage/account/work/attempt/holder/epoch/messagehash/work_evidenceid+digest. PrepareJournal outeraddswork_evidence_sha256. Maprehashes suppliedraw message/batch/account, wallet93||sig64+verifytraderEd25519, originalordered_input/canonical_stateUTF8; NSfloorconservative+retainexactstrings. Origin_sha=genuine_origin_ref=SHAoriginaltrustedORIGINartifactbytes, NOTrawcurrentaccountdigest. Source_profile exactrevieweddescriptorhash;database_markerSHAUTF8setl8-localhost3000-v1 no newline. RuntimefingerprintSHAexactbackendinterfaces/runtime-pin.json=27bfe9011f375831c59a45b8205b4e278c8c13fdde93155a5ba797dab292dd59, notruntimecommit. Work/verifierrawbytesnotinwire trustedfixedbackendsourceverifies; nofabrication. FencehashUTF8setl8-devnet-fence-v1 thenONE NUL+account32+LE64work/attempt/epoch+LE32holderlen+holderUTF8+messageSHA32. Sharedgoldenfile created independentlyPython andpassedJS; sentOriginforbackendparity.

## New focused tests

Latestcomplete11/11 passed,0fail. Rawcapturepersisted bridge/evidence/checkpoint-11.tap. Bridge/evidence/fixtures.json latest11run containsstore summaries and33? refusalcases(list). Newtestspositiveunsigned+dedup/restart, MarketfinalityClosecount2, unknown/expiry/conflictretention, tuple/bytes/proof/roles/fees negatives, slots/heights differlegit, backendbytehash/wallet/ns/fence, asyncsource stalechecks, custodydenybeforekey, disposableinmemorycryptoONLY, atomiccrashrollback and2processrace, persistentRPCbudget(noactualRPC), immutability. Oneinitialtestincorrectlyexpectedu64ns max tooverflowms; fixedtestnotcode. Latercodechanges after11run: only authorizeddev6 vendoring sofar, stillneedsnewtypedadapter+tests and semanticgrantchanges; rerunNEWbridge suiteafterchanges, nooldcampaign.

## Dev6 NOW APPROVED by Origin for additive implementation

Review /Users/rovik/Documents/ChatGPT/Setl8/coordination/reviews/sdk-p30-actions-dev6.json SHA2a505c8c54ff93ffb2710804b0a7c1a770c186de2a7238906804c45a98827ad0.
Exactbundle /Users/rovik/Documents/setl8-sdk/candidates/p30-devnet-actions-dev6/work/delivery-dev6.
Source7ac5a6b5f65b45a85c5911e697058cadc362a5cf5ebe6989a988c2522bdde9b2; npm/tgz ac7067ccd66c3462456c7daaf6e357c81ef086dec9ad761fd6a564d00bec62db; manifest2dcac92529b7ef1418d89e23cd239e95ce3bdefbed974e41ea4a0e290192729b; descriptor00d100163f8d246156d4419cae7ba972ae2b005828069aa359693a543c9a517e. Profilep30-devnet-actions-2026-11-02-v1,version0.1.0-dev.6.
Alreadyverifiedarchive/reviewhashand85safeentries+extractedNPMONLY toown p30-actions/bridge/vendor/dev6-ac706.../package (fullhashpath). NoSDKbuild/tests/rustcampaign. Filehashes savedbridge/dev6-manifest.json (85). Its package/node_modules/@solana/web3.js andbuffer symlinkEXACTexisting /Users/rovik/Documents/setl8-sdk/node_modules/{name}; packages1.98.4/6.0.3. No install or oldpinchange. Needwrite dev6.mjs loader verifyingall85thenimportcompiledindex, and actualtypeddecoder/stateobserver.

SDK API read:
- indexexports p30Actions,p30Devnet, decodeJournalBatch,journalNextHash etc.
- new p30Devnet.Context(p30Devnet.reviewedDescriptor()); decodeTradingAccount(address,owner,data) returns trader/challengeId/sizeS/seq/journalHash etc; derivations tradingAccount(trader,id),wallet(trader),config/ruleset/registry/vaultState,traderState(trader,id).
- new p30Actions.Context(p30Actions.reviewedDescriptor(),p30Devnet.reviewedDescriptor(),trader,id,sizeS).
- Snapshots {observedSlot:bigint,chainTime:bigint,trading,wallet,config,ruleset,registry,vault,traderState}; eachrecord {address:PublicKey,owner:PublicKey,data:Uint8Array}.
- ActionRequest {kind:'post_journal',batchBytes:Uint8Array,markets:sorted distinctnumber[]}; actor configured9k; cu explicit.
- ctx.prepare(request,actor,snapshots,cu) returnscanonicalinstruction; ctx.validateInstruction(request,actor,snapshot,cu,ix) requiresexact instruction-levelmeta. ctx.compile returnsserializedMessage/unsignedTransaction etc; preserveactualbackendserializedbytes, don'tassumerecompileidentity.
- preparepost checksactive/passPending0/configunpaused, sourcebatch firstSeq==account.seq+1, prevHash matches; oneMetafinalevent; lastMeta.time>=lastBatchTime and<=chainTime+2; engineVersion1, noFail. Fill/Close/Fee marketsmustbelisted. SDKtypedchecksNOTeconomicreplay.
- decodeJournalBatch {firstSeq,prevHash,events,proofs}; enforces1..8events,<=3proofs. Proofs have source/feedId/timestampNs/quantizedValue/signedUpdate. events proofindex or255. Endhash iterate await SDK.journalNextHash(previous,firstSeq+i,event,event.proof!=255?proofs[index]:undefined),endseq=firstSeq+events.length-1. Enforceunchangedrawbytes+CU/1232fromexistingparser.
- p30ContextdecodeBtcMarket exactBTC0/class6/source2feed/maxage15 etc available ifneeded.
- Fixture /Users/rovik/Documents/setl8-sdk/candidates/p30-devnet-actions-dev6/fixtures/p30-actions-synthetic.json approvedsourcefixture. Its post_journalcase has snapshots7records, batchHex,markets[0],chainTime1791813710,observedSlot517852840,cu153000. Contextdetails trader7ur...id0,size2500000000. WARNING fixtureaccount isA1! Mayuseisolatedtypeddecoderunittest clearlysyntheticABI only, NEVERreserve/prepare/liveproposal forA1. Needderive newfixtureaccount orstandalonetypedvalidationA1stillnostores/noauthority.
- ActualSDKtiming/consumerbuilderlimits described delivery/P30_ACTIONS_USAGE.md alreadyread.

## Next work

1 loader+typeddecoder using ctx.prepare/validateInstruction+SDKjournalrehash; bridge decoder becomesasync(message,work,observations) withtypedfreshsnapshots onobservation, re-resolvebackendIMMEDIATELYAFTERasyncdecoding+observationsbeforeatomicreserve/key.
2 actualSDKstate normalization/Clock/programdataimagechecks throughfreshRPC transport. Worknormalizedcurrentlylackstrader/id/size/rawaccountblob exceptdigest; deriveaccount_bindingfromSDKmaprawout.account_state_bytes, preservetrader/id/size inwork; useSDKindependentrawobserverstatecompare. NeedSDKsnapshotsrawsevenrecords andClock inobsoptionaloffline/requiredactualtypedpath. Noinventprogram/actioncodec. AccountaddressesderivationfromSDK, actualclockSysvar40bytes(offset32i64), BPFprogramdataowner/layout mustverifyfromprimarySDK/source beforeusing, notguess.
3 implement latestsemanticgrant+unsignedrevisionstategraph asdirected; pendingexacthumanconcreterun noauthorityuse.
4 addfocusedClocklag/sourceadmissionvscommittedpublication andunsignedrefresh/unknownreplacementfixtures; rerunnewbridge suiteonly.
5 finalpreservation142beforehashes, noacceptedcampaigns; source/reporthash/evidence, graphifyupdate AST, finalreportOrigin anduser. Currentreportoldcheckpointmustnotsayactualappflowworks. Dependencyrealproducer/currentstate/readGO/concretegrantstillnotavailable; beprecise.
