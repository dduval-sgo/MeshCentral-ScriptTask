/** 
* @description MeshCentral-ScriptTask database module
* @author Ryan Blenis
* @author Desmond Duval (modifications)
* Modified by Desmond Duval, 2026: redesigned interface, scheduling engine, batches, permissions and settings. See changelog.md.
* @copyright Ryan Blenis 2019
* @license Apache-2.0
*/

"use strict";
var Datastore = null;
var formatId = null;
// References to other documents are stored as strings. Jobs made by older versions on MongoDB hold their
// schedule's id as an ObjectId, so schedule lookups match either form.
function idForms(id) {
    var s = String(id);
    try { var o = formatId(s); return (o === s) ? [s] : [s, o]; } catch (e) { return [s]; }
}

// MeshCentral installs the MongoDB driver in its own node_modules. The plugin looks there (see module.paths below);
// if the plugin folder is somewhere else (a moved data folder, a container layout), load it the way MeshCentral did.
function requireMongo() {
    try { return require('mongodb'); } catch (e) { }
    try { if (require.main != null) return require.main.require('mongodb'); } catch (e) { }
    console.log('PLUGIN: ScriptTask: MeshCentral uses MongoDB, but the MongoDB driver (the "mongodb" package) could not be loaded from MeshCentral\'s or the plugin\'s folders. ScriptTask is not started. See https://github.com/dduval-sgo/MeshCentral-ScriptTask/issues/7');
    return null;
}

module.exports.CreateDB = function(meshserver) {
    var obj = {};
    var NEMongo = require(__dirname + '/nemongo.js');
    module.paths.push(require('path').join(meshserver.parentpath, 'node_modules')); // we need to push the node_modules folder for nedb
    obj.dbVersion = 1;
    
    obj.initFunctions = function () {
        obj.updateDBVersion = function(new_version) {
          return obj.scriptFile.updateOne({type: "db_version"}, { $set: {version: new_version} }, {upsert: true});
        };
        
        obj.getDBVersion = function() {
            return new Promise(function(resolve, reject) {
                obj.scriptFile.find( { type: "db_version" } ).project( { _id: 0, version: 1 } ).toArray(function(err, vers){
                    if (vers.length == 0) resolve(1);
                    else resolve(vers[0]['version']);
                });
            });
        };

        obj.addScript = function(name, content, path, filetype) {
            if (path == null) path = "Shared"
            if (filetype == 'bash') content = content.split('\r\n').join('\n').split('\r').join('\n');
            var sObj = { 
                type: 'script',
                path: path,
                name: name,
                content: content,
                contentHash: require('crypto').createHash('sha384').update(content).digest('hex'),
                filetype: filetype
            };
            return obj.scriptFile.insertOne(sObj);
        };
        
        obj.addFolder = function(name, path) {
            var sObj = {
                type: 'folder',
                path: path,
                name: name
            };
            return obj.scriptFile.insertOne(sObj);
        };
        
        obj.getScriptTree = function() {
            return obj.scriptFile.find(
                { type:
                    { $in: [ 'script', 'folder' ] }
                }
            ).sort(
                { path: 1, type: 1, name: 1 }
            ).project(
                { name: 1, path: 1, type: 1, filetype: 1 }
            ).toArray();
        };
        
        obj.update = function(id, args) {
            id = formatId(id);
            if (typeof args.content == 'string') {
                if (args.filetype == 'bash') {
                    args.content = args.content.split('\r\n').join('\n').split('\r').join('\n');
                }
                args.contentHash = require('crypto').createHash('sha384').update(args.content).digest('hex');
            }
            return obj.scriptFile.updateOne( { _id: id }, { $set: args } );
        };
        obj.delete = function(id) {
            id = formatId(id);
            return obj.scriptFile.deleteOne( { _id: id } );
        };
        obj.deleteByPath = function(path) {
          return obj.scriptFile.deleteMany( { path: path, type: { $in: ['script', 'folder'] } } );
        };
        obj.deleteSchedulesForScript = function(id) {
            id = formatId(id);
            return obj.scriptFile.deleteMany( { type: { $in: ['jobSchedule', 'groupSchedule'] }, scriptId: String(id) } );
        };
        obj.getByPath = function(path) {
          return obj.scriptFile.find( { type: { $in: [ 'script', 'folder' ] }, path: path }).toArray();
        };
        // A folder and everything below it: items whose path is the folder's path or starts with it plus '/'
        obj.getByPathPrefix = function(path) {
          var re = new RegExp('^' + path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(/|$)');
          return obj.scriptFile.find( { type: { $in: [ 'script', 'folder' ] }, path: { $regex: re } }).toArray();
        };
        // Move a folder subtree from one path to another, keeping each item's position below it
        obj.rebasePath = function(oldPath, newPath) {
          return obj.getByPathPrefix(oldPath)
          .then((items) => {
              return Promise.all(items.map(i => obj.update(i._id, { path: newPath + i.path.substring(oldPath.length) })));
          });
        };
        obj.get = function(id) {
            if (id == null || id == 'null') return new Promise(function(resolve, reject) { resolve([]); });
            id = formatId(id);
            return obj.scriptFile.find( { _id: id } ).toArray();
        };
        obj.addJob = function(passedObj) {
          var nowTime = Math.floor(new Date() / 1000);
          var defaultObj = { 
              type: 'job',
              queueTime: nowTime,
              dontQueueUntil: nowTime,
              dispatchTime: null,
              completeTime: null,
              node: null,
              scriptId: null,
              scriptName: null, // in case the original reference is deleted in the future
              replaceVars: null,
              returnVal: null,
              errorVal: null,
              returnAct: null,
              runBy: null,
              jobSchedule: null
          };
          var jObj = {...defaultObj, ...passedObj};
          
          if (jObj.node == null || jObj.scriptId == null) { console.log('PLUGIN: SciptTask: Could not add job'); return false; }
          noteNodeInUse(jObj.node);
          return obj.scriptFile.insertOne(jObj);
        };
        obj.addJobSchedule = function(schedObj) {
            schedObj.type = 'jobSchedule';
            if (schedObj.node == null || schedObj.scriptId == null) { console.log('PLUGIN: SciptTask: Could not add job schedule'); return false; }
            noteNodeInUse(schedObj.node);
            return obj.scriptFile.insertOne(schedObj);
        };
        // Group schedules: one record per schedule. Who is in the group is looked up each time it fires.
        obj.addGroupSchedule = function(schedObj) {
            return obj.scriptFile.insertOne(Object.assign({}, schedObj, { type: 'groupSchedule' }));
        };
        obj.getGroupSchedules = function(scriptId) {
            var find = { type: 'groupSchedule' };
            if (scriptId != null) find.scriptId = String(scriptId);
            return obj.scriptFile.find(find).toArray();
        };
        obj.removeJobSchedule = function (id) {
            return obj.delete(id);
        };
        // Schedules that aren't paused (optionally just one)
        obj.getActiveSchedules = function(scheduleId) {
            var find = { type: 'jobSchedule', paused: { $ne: true } };
            if (scheduleId != null) find._id = formatId(scheduleId);
            return obj.scriptFile.find(find).toArray();
        };
        // Ids of schedules that already have a job waiting or running
        obj.getScheduleIdsWithIncompleteJobs = function() {
            return obj.scriptFile.find( { type: 'job', completeTime: null, jobSchedule: { $ne: null } } ).project( { jobSchedule: 1 } ).toArray()
            .then((jobs) => jobs.map(j => String(j.jobSchedule)));
        };
        // Jobs that were never sent and are past the time their schedule's offline policy allows
        obj.getExpiredJobs = function(nowTime) {
            return obj.scriptFile.find( { type: 'job', completeTime: null, dispatchTime: null, expiresAt: { $lte: nowTime } } ).toArray();
        };
        // Paged job queries for the ScriptTask page
        obj.findJobs = function(find, sort, skip, limit) {
            return obj.scriptFile.find(Object.assign({ type: 'job' }, find)).sort(sort).skip(skip || 0).limit(limit || 50).toArray();
        };
        obj.countJobs = function(find) {
            return obj.scriptFile.countDocuments(Object.assign({ type: 'job' }, find));
        };
        obj.getAllIncompleteJobs = function() {
            return obj.scriptFile.find( { type: 'job', completeTime: null } ).toArray();
        };
        obj.getAllSchedules = function() {
            return obj.scriptFile.find( { type: 'jobSchedule' } ).toArray();
        };
        // Every device that has a job or schedule
        // Devices that have jobs or schedules. Every list request needs this, so it's kept in memory: added to as jobs
        // and schedules are created, and reloaded every minute (another MeshCentral server may share a MongoDB database).
        var nodesInUse = null, nodesInUseAt = 0, nodesInUseLoading = null;
        obj.getNodeIdsInUse = function() {
            if (nodesInUse != null && Date.now() - nodesInUseAt < 60000) return Promise.resolve(Array.from(nodesInUse));
            if (nodesInUseLoading != null) return nodesInUseLoading;
            var load = (obj.scriptFilex != null)
                ? Promise.resolve(obj.scriptFilex.getAllData().filter((d) => d.type == 'job' || d.type == 'jobSchedule').map((d) => d.node)) // NeDB: read in place, no copies
                : obj.scriptFile.distinct('node', { type: { $in: [ 'job', 'jobSchedule' ] } });
            nodesInUseLoading = load.then((ids) => {
                nodesInUse = new Set(ids.filter((n) => typeof n == 'string'));
                nodesInUseAt = Date.now();
                nodesInUseLoading = null;
                return Array.from(nodesInUse);
            }, (e) => { nodesInUseLoading = null; throw e; });
            return nodesInUseLoading;
        };
        function noteNodeInUse(nodeId) { if (nodesInUse != null && typeof nodeId == 'string') nodesInUse.add(nodeId); }
        // Batches: one run or schedule across several devices. Their jobs carry batchId (and slot, for scheduled batches).
        obj.addBatch = function(batch) {
            return obj.scriptFile.insertOne(Object.assign({ type: 'batch' }, batch));
        };
        obj.getBatch = function(batchId) {
            return obj.scriptFile.find( { type: 'batch', batchId: batchId } ).toArray().then((docs) => docs[0] || null);
        };
        obj.getBatches = function(skip, limit) {
            return obj.scriptFile.find( { type: 'batch', createdMs: { $gt: 0 } } ).sort( { createdMs: -1 } ).skip(skip || 0).limit(limit || 20).toArray();
        };
        obj.countBatches = function() {
            return obj.scriptFile.countDocuments( { type: 'batch', createdMs: { $gt: 0 } } );
        };
        obj.getJobsForBatches = function(batchIds) {
            return obj.scriptFile.find( { type: 'job', batchId: { $in: batchIds } } ).toArray();
        };
        // Saved target sets: named lists of devices, per user
        obj.getTargetSets = function(ownerId) {
            return obj.scriptFile.find( { type: 'targetSet', ownerId: ownerId } ).sort( { name: 1 } ).toArray();
        };
        obj.saveTargetSet = function(ownerId, name, nodeIds) {
            return obj.scriptFile.updateOne( { type: 'targetSet', ownerId: ownerId, name: name }, { $set: { nodeIds: nodeIds, updatedAt: Math.floor(Date.now() / 1000) } }, { upsert: true } );
        };
        obj.getSettings = function() {
            return obj.scriptFile.find( { type: 'settings' } ).toArray().then((docs) => docs[0] || {});
        };
        obj.saveSettings = function(settings) {
            return obj.scriptFile.updateOne( { type: 'settings' }, { $set: settings }, { upsert: true } );
        };
        obj.deletePendingJobsForNode = function(node) {
            return obj.scriptFile.deleteMany({ 
                type: 'job', 
                node: node,
                completeTime: null,
            });
        };
        obj.getPendingJobs = function(nodeScope) {
          if (nodeScope == null || !Array.isArray(nodeScope)) {
            return false;
          }
          // return jobs that has online nodes and queue time requirements have been met, and haven't expired
          var nowTime = Math.floor(new Date() / 1000);
          return obj.scriptFile.find( { 
              type: 'job', 
              node: { $in: nodeScope },
              completeTime: null,
              dispatchTime: null, // A run is sent once; see checkSentJobs for runs whose device restarted
              $and: [
                  { $or: [ { dontQueueUntil: null }, { dontQueueUntil: { $lte: nowTime } } ] },
                  { $or: [ { expiresAt: { $exists: false } }, { expiresAt: null }, { expiresAt: { $gt: nowTime } } ] }
              ]
          }).toArray();
        };
        obj.getIncompleteJobsForNode = function(nodeId) {
            return obj.scriptFile.find( {
                type: 'job',
                node: nodeId,
                completeTime: null
            }).sort({ dontQueueUntil: 1, queueTime: 1 }).toArray();
        };
        obj.getJobNodeHistory = function(nodeId) {
            return obj.scriptFile.find( { 
                type: 'job', 
                node: nodeId,
            }).sort({ queueTime: -1 }).limit(200).toArray();
        };
        obj.getJobScriptHistory = function(scriptId) {
            return obj.scriptFile.find( { 
                type: 'job', 
                scriptId: String(scriptId),
            }).sort({ completeTime: -1, queueTime: -1 }).limit(200).toArray();
        };
        obj.updateScriptJobName = function(scriptId, scriptName) {
            return obj.scriptFile.updateMany({ type: 'job', scriptId: String(scriptId) }, { $set: { scriptName: scriptName } });    
        };
        obj.getJobSchedulesForScript = function(scriptId) {
            return obj.scriptFile.find( { type: 'jobSchedule', scriptId: String(scriptId) } ).toArray();
        };
        obj.getJobSchedulesForNode = function (nodeId) {
            return obj.scriptFile.find( { type: 'jobSchedule', node: nodeId } ).toArray();
        };
        obj.getIncompleteJobsForSchedule = function (schedId) {
            return obj.scriptFile.find( { type: 'job', jobSchedule: { $in: idForms(schedId) }, completeTime: null } ).toArray();
        };
        obj.deleteUndispatchedJobsForSchedule = function (schedId) {
            return obj.scriptFile.deleteMany( { type: 'job', jobSchedule: { $in: idForms(schedId) }, completeTime: null, dispatchTime: null } );
        };
        obj.deletePendingJobsForSchedule = function (schedId) {
            return obj.scriptFile.deleteMany( { type: 'job', jobSchedule: { $in: idForms(schedId) }, completeTime: null } );
        };
        obj.deleteOldHistory = function(days) {
            var oldTime = Math.floor(new Date() / 1000) - (86400 * (days || 90));
            return obj.scriptFile.deleteMany( { type: 'job', completeTime: { $lte: oldTime } } ).then(function() {
                // Batches older than that with nothing left: no runs, and no schedules still making runs
                return obj.scriptFile.find( { type: 'batch', createdAt: { $lte: oldTime } } ).toArray();
            }).then(async function(batches) {
                for (var b of batches) {
                    var left = await obj.scriptFile.countDocuments( { type: { $in: ['job', 'jobSchedule', 'groupSchedule'] }, batchId: b.batchId } );
                    if (left == 0) await obj.scriptFile.deleteOne( { _id: b._id } );
                }
            });
        };
        obj.deleteVariablesForScript = function(scriptId) {
            return obj.scriptFile.deleteMany( { type: 'variable', scope: 'script', scopeTarget: String(scriptId) } );
        };
        obj.getScriptContents = function() {
            return obj.scriptFile.find( { type: 'script' } ).project( { name: 1, content: 1 } ).toArray();
        };
        obj.addVariable = function(name, scope, scopeTarget, value) {
            var vObj = { 
                type: 'variable',
                name: name,
                scope: scope,
                scopeTarget: scopeTarget,
                value: value
            };
            return obj.scriptFile.insertOne(vObj);
        };
        obj.getVariables = function(limiters) {
            if (limiters != null) {
                var find = { 
                    type: 'variable',
                    name: { $in: limiters.names },
                    $or: [ 
                        { scope: 'global' },
                        { $and: [
                            { scope: 'script' },
                            { scopeTarget: limiters.scriptId }
                          ]
                        },
                        { $and: [
                            { scope: 'mesh' },
                            { scopeTarget: limiters.meshId }
                          ]
                        },
                        { $and: [
                            { scope: 'node' },
                            { scopeTarget: limiters.nodeId }
                          ]
                        }
                    ]
                };
                return obj.scriptFile.find(find).sort({ name: 1 }).toArray();
            }
            else {
                return obj.scriptFile.find({ type: 'variable' }).sort({ name: 1 }).toArray();
            }
        };
        obj.checkDefaults = function() {
            obj.scriptFile.find( { type: 'folder', name: 'Shared', path: 'Shared' } ).toArray()
            .then(found => {
              if (found.length == 0) obj.addFolder('Shared', 'Shared');
            })
            .catch(e => { console.log('PLUGIN: ScriptTask: Default folder check failed. Error was: ', e); });
        };
        
        obj.checkDefaults();
    };
    
    if (meshserver.args.mongodb) { // use MongDB
      var mongodb = requireMongo();
      if (mongodb == null) return obj;
      mongodb.MongoClient.connect(meshserver.args.mongodb, { useNewUrlParser: true, useUnifiedTopology: true }, function (err, client) {
          if (err != null) { console.log("Unable to connect to database: " + err); process.exit(); return; }
          
          var dbname = 'meshcentral';
          if (meshserver.args.mongodbname) { dbname = meshserver.args.mongodbname; }
          const db = client.db(dbname);
          
          obj.scriptFile = db.collection('plugin_scripttask');
          // Create the indexes that are missing, and replace any whose definition changed. Others are left alone.
          var wanted = {
              ScriptName1: { name: 1 },
              ScriptPath1: { path: 1 },
              JobTime1: { queueTime: 1 },
              JobNode1: { node: 1 },
              JobScriptID1: { scriptId: 1 },
              TypeComplete1: { type: 1, completeTime: -1 },                  // History, queue, Overview
              TypeNodeComplete1: { type: 1, node: 1, completeTime: -1 },     // A device's runs and pending jobs
              TypeScriptComplete1: { type: 1, scriptId: 1, completeTime: -1 }, // A script's runs
              TypeCreated1: { type: 1, createdMs: -1 },                      // Batches, newest first
              Batch1: { batchId: 1 }
          };
          obj.scriptFile.indexes(function (err, indexes) {
              // On a new database the collection doesn't exist yet, so there is no list to read: create them all
              if (err) indexes = [];
              var existing = {};
              (indexes || []).forEach(function (ix) { existing[ix.name] = JSON.stringify(ix.key); });
              Object.keys(wanted).forEach(function (name) {
                  var key = wanted[name];
                  if (existing[name] === JSON.stringify(key)) return;
                  var create = function () { obj.scriptFile.createIndex(key, { name: name }, function (e) { if (e) console.log('PLUGIN: ScriptTask: Could not create index ' + name + ': ' + e); }); };
                  if (existing[name] != null) obj.scriptFile.dropIndex(name, create); else create();
              });
          });
          
          
          formatId = (typeof mongodb.ObjectID == 'function') ? mongodb.ObjectID : mongodb.ObjectId;
          obj.initFunctions();
    });  
    } else { // use NeDb
        try { Datastore = require('@seald-io/nedb'); } catch (ex) { } // This is the NeDB with Node 23 support.
        if (Datastore == null) {
            try { Datastore = require('@yetzt/nedb'); } catch (ex) { } // This is the NeDB with fixed security dependencies.
            if (Datastore == null) { Datastore = require('nedb'); } // So not to break any existing installations, if the old NeDB is present, use it.
        }
        if (obj.scriptFilex == null) {
            obj.scriptFilex = new Datastore({ filename: meshserver.getConfigFilePath('plugin-scripttask.db'), autoload: true });
            obj.scriptFilex.setAutocompactionInterval(40000);
            obj.scriptFilex.ensureIndex({ fieldName: 'name' });
            obj.scriptFilex.ensureIndex({ fieldName: 'path' });
            obj.scriptFilex.ensureIndex({ fieldName: 'queueTime' });
            obj.scriptFilex.ensureIndex({ fieldName: 'node' });
            obj.scriptFilex.ensureIndex({ fieldName: 'scriptId' });
            // NeDB uses one index per query, for a field compared at the top level of the query
            obj.scriptFilex.ensureIndex({ fieldName: 'completeTime' });
            obj.scriptFilex.ensureIndex({ fieldName: 'batchId', sparse: true });
            obj.scriptFilex.ensureIndex({ fieldName: 'createdMs', sparse: true });
        }
        obj.scriptFile = new NEMongo(obj.scriptFilex);
        formatId = function(id) { return id; };
        obj.initFunctions();
    }
    
    return obj;
}
