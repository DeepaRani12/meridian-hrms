import axios from 'axios';
export const api=axios.create({baseURL:import.meta.env.VITE_API_URL||'http://localhost:5000/api'});
api.interceptors.request.use(c=>{const token=localStorage.getItem('hrms-token');if(token)c.headers.Authorization=`Bearer ${token}`;if(c.url==='/face/enroll'){const employeeId=sessionStorage.getItem('hrms-enrolling-employee');if(employeeId)c.data={...c.data,employeeId};}return c;});
let onUnauthorized=()=>{};export const setUnauthorizedHandler=fn=>{onUnauthorized=fn};api.interceptors.response.use(r=>{if(r.config.url==='/face/enroll')sessionStorage.removeItem('hrms-enrolling-employee');return r},e=>{if(e.response?.status===401){localStorage.removeItem('hrms-token');onUnauthorized();}return Promise.reject(e);});
