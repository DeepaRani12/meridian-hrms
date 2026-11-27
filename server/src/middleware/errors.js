export function notFound(req,res){res.status(404).json({message:'Route not found'});}
export function errors(err,req,res,next){if(res.headersSent)return next(err);console.error(err.message);res.status(err.status||500).json({message:err.status?err.message:'An unexpected server error occurred'});}
