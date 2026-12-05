export function notFound(req,res){res.status(404).json({message:'Route not found'});}
export function errors(err,req,res,next){
  if(res.headersSent)return next(err);
  const status = err.status || (err.name === 'CastError' ? 400 : 500);
  const message = err.name === 'CastError' ? 'Invalid resource identifier' : err.status ? err.message : 'An unexpected server error occurred';
  // Log useful diagnostic metadata only; exception messages can contain request or connection details.
  console.error(JSON.stringify({event:'api.request_failed',name:err.name,code:err.code,status,method:req.method,path:req.path}));
  res.status(status).json({message});
}
